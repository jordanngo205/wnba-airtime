"""Fixed-effects models + figures: does time-zone displacement / body-clock tip time move WNBA performance?"""
import pathlib

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import statsmodels.api as sm

ROOT = pathlib.Path(__file__).resolve().parents[1]
RES, FIG = ROOT / "results", ROOT / "figures"
RES.mkdir(exist_ok=True); FIG.mkdir(exist_ok=True)

OUTCOMES = {
    "margin": "Point margin", "win": "Win probability (pts)", "net_rtg": "Net rating (per 100 poss)",
    "ortg": "Offensive rating", "drtg": "Defensive rating (lower = better)", "efg": "eFG%",
    "fg3_pct": "3P%", "ft_pct": "FT%", "tov_pct": "Turnover %", "orb_pct": "Off. rebound %",
    "fouls": "Fouls", "pace": "Pace (possessions)", "h1_margin": "1st-half margin",
    "h2_margin": "2nd-half margin", "q4_margin": "4th-quarter margin (2006+)",
}
BLUE, ORANGE, INK, MUTED, GRID = "#257de0", "#f47230", "#191919", "#666666", "#e6e6e6"


def load():
    d = pd.read_csv(ROOT / "data" / "processed" / "team_games.csv")
    opp = d[["game_id", "team_id", "b2b"]].rename(columns={"team_id": "opponent_team_id", "b2b": "opp_b2b"})
    d = d.merge(opp, on=["game_id", "opponent_team_id"], how="left")
    d = d[(d.season_type == 2) & (d.game_type == "STD") & (d.tip_ok == 1)].copy()
    d.loc[d.season < 2006, "q4_margin"] = np.nan  # two-half era: no quarters
    d["win"] = d.win * 100
    d["away"] = 1 - d.is_home
    d["rest_c"] = d.rest_days.clip(upper=5).fillna(5)
    d["km1000"] = d.km_from_prev.fillna(0) / 1000
    return d


def fit(d, y, xcols):
    """OLS of y on xcols + home + rest controls + team-season and opponent-season fixed effects; SEs clustered by game."""
    s = d.dropna(subset=[y])
    X = pd.concat([
        s[xcols + ["is_home", "b2b", "opp_b2b"]].astype(float),
        pd.get_dummies(s.team_season, prefix="t", drop_first=True, dtype=float),
        pd.get_dummies(s.opp_season, prefix="o", dtype=float),
    ], axis=1)
    # team and opponent dummies each sum to the season indicator: drop one opponent per season to keep full rank
    first_opp = "o_" + s.groupby("season").opp_season.min()
    X = X.drop(columns=list(first_opp))
    X = sm.add_constant(X)
    m = sm.OLS(s[y].astype(float), X).fit(cov_type="cluster", cov_kwds={"groups": s.game_id.values})
    return m, s


def table(d, xcols, name, contrasts=None):
    rows = []
    for y, lab in OUTCOMES.items():
        m, s = fit(d, y, xcols)
        for x in xcols:
            rows.append(dict(outcome=y, label=lab, term=x, coef=m.params[x], se=m.bse[x], p=m.pvalues[x],
                             lo=m.conf_int().loc[x, 0], hi=m.conf_int().loc[x, 1], n_term=int(s[x].astype(bool).sum()), n=len(s)))
        for cname, (a, b) in (contrasts or {}).items():
            t = m.t_test(f"{a} - {b} = 0")
            ci = t.conf_int()[0]
            rows.append(dict(outcome=y, label=lab, term=cname, coef=float(t.effect[0]), se=float(t.sd[0][0]), p=float(t.pvalue),
                             lo=ci[0], hi=ci[1], n_term=np.nan, n=len(s)))
    out = pd.DataFrame(rows)
    out.to_csv(RES / f"{name}.csv", index=False, float_format="%.4f")
    return out


def style(ax):
    for sp in ("top", "right", "left"):
        ax.spines[sp].set_visible(False)
    ax.spines["bottom"].set_color(GRID)
    ax.tick_params(colors=MUTED, length=0, labelsize=9)
    ax.grid(axis="x", color=GRID, lw=0.8); ax.set_axisbelow(True)


def coefplot(res, terms, labels, title, sub, fname, outcome="margin", xlabel="Adjusted point margin vs. baseline (95% CI)", color=BLUE):
    r = res[res.outcome == outcome].set_index("term").loc[terms]
    fig, ax = plt.subplots(figsize=(7.6, 0.62 * len(terms) + 1.9), dpi=200)
    yy = np.arange(len(terms))[::-1]
    ax.axvline(0, color=MUTED, lw=1)
    ax.hlines(yy, r.lo, r.hi, color=color, lw=2)
    ax.plot(r.coef, yy, "o", ms=8, color=color, mec="white", mew=1.5)
    for y0, (_, row) in zip(yy, r.iterrows()):
        n = f"  n={int(row.n_term):,}" if row.n_term == row.n_term else ""
        ax.annotate(f"{row.coef:+.1f}{n}", (max(row.hi, 0), y0), xytext=(6, 0), textcoords="offset points",
                    va="center", fontsize=9, color=INK)
    ax.set_yticks(yy); ax.set_yticklabels(labels, fontsize=10, color=INK)
    ax.set_xlabel(xlabel, fontsize=9, color=MUTED)
    ax.set_ylim(-0.6, len(terms) - 0.4)
    lo, hi = min(r.lo.min(), 0), max(r.hi.max(), 0)
    ax.set_xlim(lo - 0.08 * (hi - lo), hi + 0.3 * (hi - lo))
    style(ax)
    fig.suptitle(title, x=0.02, ha="left", fontsize=12.5, fontweight="bold", color=INK)
    fig.text(0.02, 0.985 - 0.36 / fig.get_figheight() * 1.0 - 0.02, sub, fontsize=9, color=MUTED, ha="left", va="top")
    fig.tight_layout(rect=(0, 0, 1, 1 - 0.62 / fig.get_figheight()))
    fig.savefig(FIG / fname, facecolor="white"); plt.close(fig)


def main():
    d = load()
    aw = d[d.away == 1]
    lines = [f"team-games: {len(d):,}  games: {d.game_id.nunique():,}  seasons: {d.season.min()}-{d.season.max()} (no 2020)"]

    # ---------- exposure: what does the schedule actually ask of bodies? ----------
    aw = aw.assign(dir=np.select([aw.tz_vs_home <= -2, aw.tz_vs_home >= 2], ["West 2-3 zones", "East 2-3 zones"], "Within 1 zone"))
    bins = [10, 12, 14, 16, 18, 19.5, 20.75, 24]
    blab = ["before noon", "12-2pm", "2-4pm", "4-6pm", "6-7:30pm", "7:30-8:45pm", "8:45pm or later"]
    aw["hc_bin"] = pd.cut(aw.home_clock_tip, bins, right=False, labels=blab)
    expo = pd.crosstab(aw.hc_bin, aw["dir"], normalize="columns").mul(100).round(1)
    expo.to_csv(RES / "exposure_home_clock_tip.csv")
    lines += ["", "share of away games by home-clock tip time (%)", expo.to_string()]

    fig, ax = plt.subplots(figsize=(7.6, 4.2), dpi=200)
    x = np.arange(len(blab)); w = 0.38
    for i, (k, c) in enumerate([("West 2-3 zones", BLUE), ("East 2-3 zones", ORANGE)]):
        b = ax.bar(x + (i - 0.5) * (w + 0.03), expo[k], w, color=c, label=f"Away team is {k.lower()} from home")
        for xi, v in zip(x, expo[k]):
            if v >= 1:
                ax.text(xi + (i - 0.5) * (w + 0.03), v + 0.8, f"{v:.0f}%", ha="center", fontsize=8.5, color=INK)
    ax.set_xticks(x); ax.set_xticklabels(blab, fontsize=8.5)
    ax.set_ylabel("Share of those away games", fontsize=9, color=MUTED)
    ax.set_xlabel("Tip-off time on the away team's HOME clock", fontsize=9, color=MUTED)
    style(ax); ax.grid(axis="x", visible=False); ax.grid(axis="y", color=GRID, lw=0.8)
    ax.legend(frameon=False, fontsize=9, loc="upper left")
    ax.set_title("Going west means late nights; going east means early starts", loc="left", fontsize=12.5, fontweight="bold", color=INK, pad=12)
    fig.tight_layout(); fig.savefig(FIG / "01_home_clock_exposure.png", facecolor="white"); plt.close(fig)

    # ---------- M1: zones away from home ----------
    for k, cond in {"w23": d.tz_vs_home <= -2, "w1": d.tz_vs_home == -1, "e1": d.tz_vs_home == 1, "e23": d.tz_vs_home >= 2}.items():
        d[k] = (cond & (d.away == 1)).astype(int)
    m1 = table(d, ["w23", "w1", "e1", "e23"], "m1_zones_from_home", {"w23_minus_e23": ("w23", "e23")})
    coefplot(m1, ["w23", "w1", "e1", "e23"],
             ["2-3 zones WEST of home", "1 zone west", "1 zone east", "2-3 zones EAST of home"],
             "Road teams far from their home time zone do slightly worse - in both directions",
             "Away-team point margin relative to an away game in the home time zone. Team-season and opponent-season\nfixed effects, home court, back-to-backs. WNBA regular seasons 2003-2026.",
             "02_zones_from_home.png")

    # ---------- M2: the LA 4pm vs 7pm question ----------
    far_w, far_e = (d.tz_vs_home <= -2) & (d.away == 1), (d.tz_vs_home >= 2) & (d.away == 1)
    d["w_late"] = (far_w & (d.home_clock_tip >= 20.75)).astype(int)   # e.g. 7pm PT = 10pm ET
    d["w_norm"] = (far_w & (d.home_clock_tip < 20.75)).astype(int)    # e.g. 4pm PT = 7pm ET
    d["e_early"] = (far_e & (d.home_clock_tip < 14)).astype(int)      # e.g. 1pm ET = 10am PT
    d["e_norm"] = (far_e & (d.home_clock_tip >= 14)).astype(int)      # e.g. 7pm ET = 4pm PT
    d["day_away"] = ((d.local_tip < 17) & (d.away == 1)).astype(int)  # generic day-game effect for visitors
    terms = ["w_late", "w_norm", "e_early", "e_norm"]
    m2 = table(d, terms + ["day_away"], "m2_body_clock_tip",
               {"w_late_minus_w_norm": ("w_late", "w_norm"), "e_early_minus_e_norm": ("e_early", "e_norm")})
    coefplot(m2, terms,
             ["West trip, tip 8:45pm+ on home clock\n(7pm in LA = 10pm in Toronto)",
              "West trip, tip before 8:45pm home clock\n(4pm in LA = 7pm in Toronto)",
              "East trip, tip before 2pm home clock\n(1pm in NY = 10am in LA)",
              "East trip, tip 2pm+ on home clock\n(7pm in NY = 4pm in LA)"],
             "Late body-clock tips are not clearly worse than normal ones",
             "Away teams 2-3 zones from home, split by tip time on their home clock. Baseline: away game within 1 zone of home.\nSame controls, plus a day-game term for visitors.",
             "03_body_clock_tip.png")

    coefplot(m2, terms,
             ["West trip, late tip (10pm+ Toronto-style)", "West trip, normal tip", "East trip, early tip", "East trip, normal tip"],
             "Win chance: the one signal is late tips on west trips",
             "Same model as figure 3, outcome = win (x100), so units are percentage points of win probability.",
             "04_body_clock_tip_win.png", outcome="win", xlabel="Adjusted win probability vs. baseline, pct. points (95% CI)", color=ORANGE)

    # ---------- M3: first game in the new zone vs later games (acclimatisation) ----------
    d["w_first"] = (far_w & (d.new_zone == 1)).astype(int); d["w_later"] = (far_w & (d.new_zone == 0)).astype(int)
    d["e_first"] = (far_e & (d.new_zone == 1)).astype(int); d["e_later"] = (far_e & (d.new_zone == 0)).astype(int)
    m3 = table(d, ["w_first", "w_later", "e_first", "e_later"], "m3_first_vs_later",
               {"w_first_minus_later": ("w_first", "w_later"), "e_first_minus_later": ("e_first", "e_later")})

    # ---------- M4: the trip since the previous game (direction, distance), incl. coming home ----------
    tz = d.tz_from_prev.fillna(0)
    d["trip_w"] = (tz <= -2).astype(int); d["trip_e"] = (tz >= 2).astype(int)
    d["trip_e_home"] = ((tz >= 2) & (d.is_home == 1)).astype(int); d["trip_w_home"] = ((tz <= -2) & (d.is_home == 1)).astype(int)
    m4 = table(d, ["trip_w", "trip_e", "trip_w_home", "trip_e_home", "km1000"], "m4_trip_since_last_game",
               {"trip_e_minus_trip_w": ("trip_e", "trip_w")})

    # ---------- M5: acclimatisation-adjusted body clock ----------
    d["lag_e"] = d.body_lag.clip(lower=0); d["lag_w"] = (-d.body_lag).clip(lower=0)
    m5 = table(d, ["lag_e", "lag_w"], "m5_modelled_body_lag")
    lines += ["", f"modelled residual body lag >= 1h at tip: {(d.body_lag.abs() >= 1).mean() * 100:.1f}% of team-games; >= 2h: {(d.body_lag.abs() >= 2).mean() * 100:.1f}%"]

    # ---------- M6: all outcomes for the headline scenario ----------
    r = m2[m2.term.isin(["w_late", "w_norm", "e_early", "e_norm"])]
    wide = r.assign(cell=r.coef.map("{:+.2f}".format) + " (" + r.se.map("{:.2f}".format) + ")" + np.where(r.p < 0.05, "*", "")) \
            .pivot(index="label", columns="term", values="cell").loc[list(OUTCOMES.values()), ["w_late", "w_norm", "e_early", "e_norm"]]
    wide.to_csv(RES / "m2_all_outcomes_wide.csv")

    pd.set_option("display.width", 250)
    for name, m in [("M1 zones from home", m1), ("M2 body-clock tip", m2), ("M3 first vs later", m3), ("M4 trip since last game", m4), ("M5 modelled lag (per hour)", m5)]:
        lines += ["", "== " + name + " =="]
        key = m[m.outcome.isin(["margin", "win", "net_rtg", "ortg", "drtg", "efg", "ft_pct", "tov_pct", "h2_margin", "q4_margin"])]
        lines.append(key.assign(v=key.coef.map("{:+.2f}".format) + " [" + key.p.map("{:.2f}".format) + "]")
                     .pivot(index="outcome", columns="term", values="v").to_string())
        lines.append("n per term: " + str(m[m.outcome == "margin"].set_index("term").n_term.dropna().astype(int).to_dict()))
    (RES / "summary.txt").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
