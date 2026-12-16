"""Deep dive: plain-language charts, player-level shooting, playoffs, charter era, per-team scatter plots."""
import importlib.util
import pathlib

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import statsmodels.formula.api as smf

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("an", ROOT / "src" / "03_analyze.py")
an = importlib.util.module_from_spec(spec); spec.loader.exec_module(an)
FIG, RES = ROOT / "figures", ROOT / "results"
BLUE, ORANGE, AQUA, INK, MUTED, GRID, GREY = "#257de0", "#f47230", "#00b894", "#191919", "#666666", "#e6e6e6", "#b5b5b5"
RNG = np.random.default_rng(7)
NOTES = []


def note(s):
    NOTES.append(s); print(s)


def frame(ax, grid="y"):
    for sp in ("top", "right", "left"):
        ax.spines[sp].set_visible(False)
    ax.spines["bottom"].set_color(GRID)
    ax.tick_params(colors=MUTED, length=0, labelsize=9)
    ax.grid(axis=grid, color=GRID, lw=0.8); ax.set_axisbelow(True)


def titled(fig, title, sub, top=None, extra=0.0):
    """Title + subtitle laid out in inches, so they never collide with the plot area."""
    H = fig.get_figheight()
    lines = sub.count("\n") + 1
    fig.text(0.02, 1 - 0.22 / H, title, fontsize=13, fontweight="bold", color=INK, ha="left", va="top")
    fig.text(0.02, 1 - 0.58 / H, sub, fontsize=9, color=MUTED, ha="left", va="top", linespacing=1.4)
    fig.subplots_adjust(top=1 - (0.75 + 0.2 * lines + 0.35 + extra) / H)


def save(fig, name):
    fig.savefig(FIG / name, facecolor="white", dpi=200); plt.close(fig)


def all_games():
    """Every completed game incl. playoffs (not just the regular-season sample used in 03)."""
    d = pd.read_csv(ROOT / "data" / "processed" / "team_games.csv")
    opp = d[["game_id", "team_id", "b2b"]].rename(columns={"team_id": "opponent_team_id", "b2b": "opp_b2b"})
    d = d.merge(opp, on=["game_id", "opponent_team_id"], how="left")
    d = d[(d.tip_ok == 1) & (d.game_type != "CC")].copy()
    d.loc[d.season < 2006, ["q1_margin", "q2_margin", "q3_margin", "q4_margin"]] = np.nan
    d["win"] = d.win * 100
    d["away"] = 1 - d.is_home
    return d


def add_scenarios(d):
    aw = d.away == 1
    far_w, far_e = aw & (d.tz_vs_home <= -2), aw & (d.tz_vs_home >= 2)
    d["w_late"] = (far_w & (d.home_clock_tip >= 20.75)).astype(int)
    d["w_norm"] = (far_w & (d.home_clock_tip < 20.75)).astype(int)
    d["e_early"] = (far_e & (d.home_clock_tip < 14)).astype(int)
    d["e_norm"] = (far_e & (d.home_clock_tip >= 14)).astype(int)
    d["day_away"] = (aw & (d.local_tip < 17)).astype(int)
    d["e_first"] = (far_e & (d.new_zone == 1)).astype(int)
    d["near_away"] = (aw & (d.tz_vs_home.abs() <= 1)).astype(int)
    for k, c in {"z_m3": -3, "z_m2": -2, "z_m1": -1, "z_p1": 1, "z_p2": 2, "z_p3": 3}.items():
        d[k] = (aw & (d.tz_vs_home == c)).astype(int)
    return d


def coef(m, k):
    ci = m.conf_int().loc[k]
    return m.params[k], ci[0], ci[1], m.pvalues[k]


# ---------------------------------------------------------------- 1. raw vs fair: zones from home
def fig_zones(d):
    r = d[d.season_type == 2]
    base = r[(r.away == 1) & (r.tz_vs_home == 0)].win.mean()
    terms = ["z_m3", "z_m2", "z_m1", "z_p1", "z_p2", "z_p3"]
    m, _ = an.fit(r, "win", terms)
    lab = ["3 zones\nwest", "2 zones\nwest", "1 zone\nwest", "Same\nzone", "1 zone\neast", "2 zones\neast", "3 zones\neast"]
    vals = [-3, -2, -1, 0, 1, 2, 3]
    raw = [r[(r.away == 1) & (r.tz_vs_home == v)].win.mean() for v in vals]
    n = [int(((r.away == 1) & (r.tz_vs_home == v)).sum()) for v in vals]
    adj, lo, hi = [], [], []
    for v in vals:
        if v == 0:
            adj.append(base); lo.append(np.nan); hi.append(np.nan); continue
        k = terms[[-3, -2, -1, 1, 2, 3].index(v)]
        c, l, h, _ = coef(m, k); adj.append(base + c); lo.append(base + l); hi.append(base + h)
    pd.DataFrame(dict(zone=vals, n=n, raw=raw, fair=adj, fair_lo=lo, fair_hi=hi)).round(2).to_csv(RES / "d1_road_win_by_zone.csv", index=False)
    wbase = d[d.season_type == 2].assign(wc=lambda x: x.team_location.isin(["Seattle", "Los Angeles", "Phoenix", "Las Vegas", "Sacramento", "Golden State", "Portland"]))
    note(f"[zones] raw road win%: 2-3 zones west {np.mean(raw[:2]):.1f} vs 2-3 east {np.mean(raw[-2:]):.1f}; fair: {np.mean(adj[:2]):.1f} vs {np.mean(adj[-2:]):.1f}. "
         f"Western-based teams' overall win% {wbase[wbase.wc].win.mean():.1f} vs others {wbase[~wbase.wc].win.mean():.1f}")

    fig, ax = plt.subplots(figsize=(8.4, 5.4))
    x = np.arange(7); w = 0.38
    ax.bar(x - w / 2 - 0.015, raw, w, color=GREY, label="As recorded (raw road win %)")
    ax.bar(x + w / 2 + 0.015, adj, w, color=BLUE, label="Fair comparison (same team & season, opponent strength removed)")
    ax.errorbar(x + w / 2 + 0.015, adj, yerr=[np.array(adj) - np.array(lo), np.array(hi) - np.array(adj)], fmt="none", ecolor=INK, elinewidth=1, capsize=0)
    for xi, a_, b_, nn in zip(x, raw, adj, n):
        ax.text(xi - w / 2 - 0.015, a_ + 0.8, f"{a_:.0f}%", ha="center", fontsize=8.5, color=INK)
        ax.text(xi + w / 2 + 0.015, 2, f"{b_:.0f}%", ha="center", fontsize=8.5, color="white", fontweight="bold")
    ax.set_xticks(x); ax.set_xticklabels([f"{l_}\n{nn:,} games" for l_, nn in zip(lab, n)], fontsize=8.5, color=INK)
    ax.set_ylim(0, 52); ax.set_ylabel("Road team win %", fontsize=9, color=MUTED)
    ax.axhline(base, color=MUTED, lw=0.8, ls=(0, (3, 3)))
    frame(ax); ax.legend(frameon=False, fontsize=8.5, loc="lower left", bbox_to_anchor=(0, 1.0), ncol=1)
    titled(fig, "Flying west looks costly - until you account for who was flying",
           "Raw numbers say East-based teams lose more often on West Coast trips. But for 20 years the West had the stronger teams.\n"
           "Comparing each team with itself, the time-zone gap mostly disappears.\n"
           "Black lines: 95% confidence. Dashed line: a normal road game (same zone). Regular seasons 2003-2026.", extra=0.45)
    save(fig, "05_raw_vs_fair_zones.png")


# ---------------------------------------------------------------- 2. body-clock tip time
def fig_clock(d):
    r = d[d.season_type == 2].copy()
    bins = [(0, 14, "Before 2pm"), (14, 17, "2-5pm"), (17, 20.75, "5-8:45pm\n(normal)"), (20.75, 21.5, "8:45-9:30pm"), (21.5, 24, "9:30pm or later")]
    keys = []
    for i, (a, b, _) in enumerate(bins):
        if i == 2:
            continue
        k = f"hc{i}"; keys.append(k)
        r[k] = ((r.away == 1) & r.home_clock_tip.between(a, b, inclusive="left")).astype(int)
    m, _ = an.fit(r, "win", keys + ["day_away"])
    base = r[(r.away == 1) & r.home_clock_tip.between(17, 20.75, inclusive="left")].win.mean()
    rows = []
    for i, (a, b, lab) in enumerate(bins):
        n = int(((r.away == 1) & r.home_clock_tip.between(a, b, inclusive="left")).sum())
        if i == 2:
            rows.append((lab, base, np.nan, np.nan, n, np.nan)); continue
        c, lo, hi, p = coef(m, f"hc{i}")
        rows.append((lab, base + c, base + lo, base + hi, n, p))
    t = pd.DataFrame(rows, columns=["tip", "win", "lo", "hi", "n", "p"]); t.round(3).to_csv(RES / "d2_win_by_body_clock_tip.csv", index=False)
    note("[clock] " + "; ".join(f"{a.replace(chr(10), ' ')}: {b:.1f}% (n={n}, p={p:.2f})" for a, b, _, _, n, p in rows))

    fig, ax = plt.subplots(figsize=(8.4, 4.6))
    x = np.arange(len(t))
    cols = [ORANGE, ORANGE, GREY, BLUE, BLUE]
    ax.bar(x, t.win, 0.6, color=cols)
    ax.errorbar(x, t.win, yerr=[t.win - t.lo, t.hi - t.win], fmt="none", ecolor=INK, elinewidth=1)
    for xi, row in t.iterrows():
        ax.text(xi, 2, f"{row.win:.0f}%", ha="center", fontsize=10, color="white", fontweight="bold")
    ax.set_xticks(x); ax.set_xticklabels([f"{a_}\n{n_:,} games" for a_, n_ in zip(t.tip.str.replace("\n", " "), t.n)], fontsize=8.5, color=INK)
    ax.set_ylim(0, 58); ax.set_ylabel("Road team win % (fair comparison)", fontsize=9, color=MUTED)
    ax.text(0.5, 53, "mostly East trips\n(early body clock)", ha="center", fontsize=8.5, color=ORANGE)
    ax.text(3.5, 53, "mostly West trips\n(late body clock)", ha="center", fontsize=8.5, color=BLUE)
    frame(ax)
    titled(fig, "What time is it back home at tip-off?",
           "Road win % by tip-off time on the visitors' home clock (e.g. 7pm in LA = 10pm for a Toronto/NY team).\n"
           "Same team, same season, opponent strength and back-to-backs removed. Black lines: 95% confidence.")
    save(fig, "06_body_clock_tip.png")


# ---------------------------------------------------------------- 3. quarter by quarter
def fig_quarters(d):
    r = d[(d.season_type == 2) & (d.season >= 2006)]
    out = []
    for q in ["q1_margin", "q2_margin", "q3_margin", "q4_margin"]:
        m, _ = an.fit(r, q, ["w_late", "w_norm", "e_early", "e_norm", "day_away"])
        for k in ("w_late", "e_early"):
            c, lo, hi, p = coef(m, k); out.append((q[:2].upper(), k, c, lo, hi, p))
    t = pd.DataFrame(out, columns=["q", "k", "c", "lo", "hi", "p"]); t.round(3).to_csv(RES / "d3_quarter_margins.csv", index=False)
    note("[quarters] late-west visitors by quarter: " + ", ".join(f"{a} {c:+.2f} (p={p:.2f})" for a, k, c, lo, hi, p in out if k == "w_late"))
    fig, ax = plt.subplots(figsize=(8.4, 4.4))
    x = np.arange(4); w = 0.36
    for j, (k, col, lab) in enumerate([("w_late", BLUE, f"West trip, late body-clock tip (n={int(r.w_late.sum())})"), ("e_early", ORANGE, f"East trip, early body-clock tip (n={int(r.e_early.sum())})")]):
        s = t[t.k == k]
        xx = x + (j - 0.5) * (w + 0.03)
        ax.bar(xx, s.c, w, color=col, label=lab)
        ax.errorbar(xx, s.c, yerr=[s.c - s.lo, s.hi - s.c], fmt="none", ecolor=INK, elinewidth=1)
        for xi, v in zip(xx, s.c):
            ax.text(xi - w / 2 + 0.02, v + (0.06 if v >= 0 else -0.06), f"{v:+.1f}", ha="left", va="bottom" if v >= 0 else "top", fontsize=8.5, color=INK)
    ax.axhline(0, color=MUTED, lw=1)
    ax.set_xticks(x); ax.set_xticklabels(["1st quarter", "2nd quarter", "3rd quarter", "4th quarter"], fontsize=9.5, color=INK)
    ax.set_ylabel("Points per quarter vs. a normal road game", fontsize=9, color=MUTED)
    frame(ax); ax.legend(frameon=False, fontsize=8.5, loc="lower left", bbox_to_anchor=(0, 1.0), ncol=2)
    titled(fig, "Where the points go: quarter by quarter",
           "Away-team scoring margin in each quarter, compared with a road game in its own time zone (fair comparison).\n"
           "Black lines: 95% confidence. Seasons 2006-2026 (quarters started in 2006).", extra=0.3)
    save(fig, "07_quarters.png")


# ---------------------------------------------------------------- 4. PDF-style scatter, league-wide
def fig_scatter(d):
    a = d[(d.season_type == 2) & (d.away == 1) & d.km_from_prev.notna()].copy()
    a["net_dm"] = a.net_rtg - a.groupby("team_season").net_rtg.transform("mean")
    a["km"] = a.km_from_prev
    m = smf.ols("net_dm ~ I(km/1000)", a).fit(cov_type="cluster", cov_kwds={"groups": a.game_id})
    s, lo, hi, p = coef(m, "I(km / 1000)")
    note(f"[scatter] road net rating vs own season road avg: {s:+.2f} per 1,000 km (CI {lo:+.2f} to {hi:+.2f}, p={p:.3f}), n={len(a)}; r={a[['km','net_dm']].corr().iloc[0,1]:.3f}")
    a["bin"] = pd.qcut(a.km.rank(method="first"), 15, labels=False)
    b = a.groupby("bin").agg(km=("km", "mean"), y=("net_dm", "mean"), se=("net_dm", lambda v: v.std() / np.sqrt(len(v))), n=("km", "size"))
    xs = np.linspace(0, a.km.max(), 50)
    pr = m.get_prediction(pd.DataFrame({"km": xs})).summary_frame()

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(10, 4.6), sharex=True)
    ax1.scatter(a.km, a.net_dm, s=5, color=BLUE, alpha=0.18, lw=0)
    ax1.set_ylim(-60, 60)
    ax1.set_title("Every road game (n=%s)" % f"{len(a):,}", fontsize=10, color=INK, loc="left")
    ax2.errorbar(b.km, b.y, yerr=1.96 * b.se, fmt="o", color=BLUE, ms=7, mec="white", mew=1.2, elinewidth=1, ecolor=BLUE)
    ax2.set_title("Same games, averaged into 15 groups by distance", fontsize=10, color=INK, loc="left")
    for ax in (ax1, ax2):
        ax.fill_between(xs, pr.mean_ci_lower, pr.mean_ci_upper, color=ORANGE, alpha=0.18, lw=0)
        ax.plot(xs, pr["mean"], color=ORANGE, lw=2)
        ax.axhline(0, color=MUTED, lw=0.8)
        ax.set_xlabel("Distance flown since previous game (km)", fontsize=9, color=MUTED)
        frame(ax, "both")
    ax1.set_ylabel("Net rating vs. team's usual road level", fontsize=9, color=MUTED)
    ax2.set_ylim(-7, 5)
    ax2.text(xs[-1], pr["mean"].iloc[-1] - 1.0, f"{s:+.2f} per 1,000 km", fontsize=9, color=ORANGE, ha="right", va="top")
    titled(fig, "Longer flights, slightly worse nights - but the effect is tiny next to game-to-game noise",
           "Net rating = points scored minus allowed per 100 possessions, relative to that team's road average that season.\n"
           "Orange: straight-line fit with 95% band. Regular seasons 2003-2026.")
    save(fig, "08_distance_scatter.png")


# ---------------------------------------------------------------- 5. per-team scatter (PDF style) + is it noise?
def fig_teams(d):
    a = d[(d.season_type == 2) & (d.away == 1) & d.km_from_prev.notna()].copy()
    a["net_dm"] = a.net_rtg - a.groupby("team_season").net_rtg.transform("mean")
    cur = a[a.season == a.season.max()].groupby("team_id").team_location.first()
    a = a[a.team_id.isin(cur.index)]
    teams = cur.sort_values().index
    fig, axes = plt.subplots(3, 5, figsize=(12, 7.6), sharex=True, sharey=True)
    rows = []
    for ax, tid in zip(axes.flat, teams):
        t = a[a.team_id == tid]
        m = smf.ols("net_dm ~ I(km_from_prev/1000)", t).fit()
        sl, lo, hi, p = coef(m, "I(km_from_prev / 1000)")
        rows.append((cur[tid], len(t), t.season.nunique(), sl, lo, hi, p))
        xs = np.linspace(0, 4300, 30)
        pr = m.get_prediction(pd.DataFrame({"km_from_prev": xs})).summary_frame()
        ax.scatter(t.km_from_prev, t.net_dm, s=4, color=BLUE, alpha=0.3, lw=0)
        ax.fill_between(xs, pr.mean_ci_lower, pr.mean_ci_upper, color=ORANGE, alpha=0.2, lw=0)
        ax.plot(xs, pr["mean"], color=ORANGE, lw=1.8)
        ax.axhline(0, color=MUTED, lw=0.6)
        ax.set_title(f"{cur[tid]}", fontsize=9.5, color=INK, loc="left", fontweight="bold")
        ax.text(0.98, 0.04, f"{sl:+.1f} / 1,000 km\n{len(t)} games", transform=ax.transAxes, fontsize=7.5, color=MUTED, ha="right")
        ax.set_ylim(-45, 45); frame(ax, "both")
    for ax in axes.flat[len(teams):]:
        ax.axis("off")
    fig.supxlabel("Distance flown since previous game (km)", fontsize=9, color=MUTED)
    fig.supylabel("Net rating vs. usual road level", fontsize=9, color=MUTED)
    tt = pd.DataFrame(rows, columns=["team", "games", "seasons", "slope", "lo", "hi", "p"]).round(3)
    tt.to_csv(RES / "d5_team_slopes.csv", index=False)
    titled(fig, "Each franchise, every road game in its history (PDF-style, but up to 23 seasons instead of one)",
           "Orange line + band: fit and 95% confidence. Almost every band includes zero - no team is reliably 'hurt' or 'helped' by distance.\n"
           "Golden State (2025-) and Toronto/Portland (2026-) are new, so their bands are wide. Franchise history includes relocations (e.g. Dallas = Detroit/Tulsa).")
    fig.subplots_adjust(left=0.06, bottom=0.08, hspace=0.38)
    save(fig, "09_team_scatter.png")
    note("[teams] slopes: " + "; ".join(f"{r.team} {r.slope:+.1f} (p={r.p:.2f})" for r in tt.itertuples()))

    # single-season per-team slopes (what the NBA PDF did) vs. shuffled distances
    s = a.groupby("team_season").filter(lambda g: len(g) >= 12)
    def slopes(df, col):
        return df.groupby("team_season").apply(lambda g: np.polyfit(g[col] / 1000, g.net_dm, 1)[0], include_groups=False)
    real = slopes(s, "km_from_prev")
    fake = []
    for _ in range(100):
        s2 = s.copy(); s2["kms"] = s2.groupby("team_season").km_from_prev.transform(lambda v: RNG.permutation(v.values))
        fake.append(slopes(s2, "kms").values)
    fake = np.concatenate(fake)
    corr_real = s.groupby("team_season").apply(lambda g: g.km_from_prev.corr(g.net_dm), include_groups=False)
    note(f"[noise] single-season team slopes: SD real {real.std():.2f} vs shuffled {fake.std():.2f}; "
         f"share |r|>0.3: real {(corr_real.abs() > 0.3).mean() * 100:.0f}%; team-seasons={len(real)}")
    fig, ax = plt.subplots(figsize=(8.4, 4.4))
    bins = np.linspace(-12, 12, 41)
    ax.hist(np.clip(fake, -12, 12), bins=bins, density=True, color=GREY, label="Distances shuffled at random (pure chance)")
    ax.hist(np.clip(real.values, -12, 12), bins=bins, density=True, histtype="step", lw=2.2, color=BLUE, label="Real single-season team slopes")
    ax.set_xlabel("Slope for one team in one season: net rating change per 1,000 km", fontsize=9, color=MUTED)
    ax.set_yticks([]); frame(ax, "x"); ax.legend(frameon=False, fontsize=9, loc="lower left", bbox_to_anchor=(0, 1.0), ncol=2)
    titled(fig, "One-season, one-team travel scatter plots are mostly noise",
           f"{len(real)} WNBA team-seasons. If we randomly shuffle each team's travel distances, we get the same spread of 'hurt' and 'helped' teams.\n"
           "So 'Team X struggles with travel' from a single season (like the NBA 2018 paper) can't be told apart from luck.", extra=0.3)
    save(fig, "10_single_season_noise.png")


# ---------------------------------------------------------------- 6. player-level shooting
def players(d):
    import glob
    pb = pd.concat([pd.read_parquet(f) for f in sorted(glob.glob(str(ROOT / "data" / "raw" / "pb_*.parquet")))])
    pb = pb[(pb.did_not_play != True) & (pd.to_numeric(pb.minutes, errors="coerce") >= 10)].copy()  # noqa: E712
    num = ["minutes", "field_goals_made", "field_goals_attempted", "three_point_field_goals_made", "three_point_field_goals_attempted",
           "free_throws_made", "free_throws_attempted", "points", "turnovers"]
    pb[num] = pb[num].apply(pd.to_numeric, errors="coerce")
    pb["game_id"] = pb.game_id.astype(int); pb["team_id"] = pb.team_id.astype(int)
    keys = ["game_id", "team_id", "season_type", "away", "w_late", "w_norm", "e_early", "e_norm", "e_first", "near_away", "b2b", "tz_vs_home"]
    p = pb.merge(d[keys], on=["game_id", "team_id"], how="inner", suffixes=("_pb", ""))
    p = p[p.season_type == 2]
    p["ps"] = p.athlete_id.astype(str) + "_" + p.season.astype(str)
    # expectation: the same player's ROAD average that season, leaving this game out
    r = p[p.away == 1].copy()
    stats = {"FG%": ("field_goals_made", "field_goals_attempted"), "3P%": ("three_point_field_goals_made", "three_point_field_goals_attempted"),
             "FT%": ("free_throws_made", "free_throws_attempted")}
    for lab, (mk, at) in stats.items():
        tm, ta = r.groupby("ps")[mk].transform("sum") - r[mk], r.groupby("ps")[at].transform("sum") - r[at]
        r[f"exp_{mk}"] = r[at] * (tm / ta.replace(0, np.nan))
    tmin = r.groupby("ps").minutes.transform("sum") - r.minutes
    tpts = r.groupby("ps").points.transform("sum") - r.points
    r["exp_pts"] = r.minutes * tpts / tmin.replace(0, np.nan)
    tto = r.groupby("ps").turnovers.transform("sum") - r.turnovers
    r["exp_to"] = r.minutes * tto / tmin.replace(0, np.nan)
    r = r[r.groupby("ps").game_id.transform("size") >= 8]
    scen = {"Normal road game\n(same/next zone)": r.near_away == 1, "West trip,\nlate body clock": r.w_late == 1,
            "East trip,\nearly body clock": r.e_early == 1, "First game after\nflying 2-3 zones east": r.e_first == 1,
            "Back-to-back\non the road": r.b2b == 1}
    gids = r.game_id.unique()

    def metric(df):
        out = {}
        for lab, (mk, at) in stats.items():
            ok = df[f"exp_{mk}"].notna()
            out[lab] = 100 * (df.loc[ok, mk].sum() - df.loc[ok, f"exp_{mk}"].sum()) / df.loc[ok, at].sum()
        ok = df.exp_pts.notna()
        out["Points"] = 100 * (df.loc[ok, "points"].sum() / df.loc[ok, "exp_pts"].sum() - 1)
        ok = df.exp_to.notna()
        out["Turnovers"] = 100 * (df.loc[ok, "turnovers"].sum() / df.loc[ok, "exp_to"].sum() - 1)
        return out
    res = []
    for lab, mask in scen.items():
        sub = r[mask]
        est = metric(sub)
        # bootstrap over games
        g = sub.groupby("game_id")
        idx = {k: np.asarray(v) for k, v in g.groups.items()}
        keysg = np.array(list(idx))
        boots = []
        for _ in range(200):
            pick = RNG.choice(keysg, len(keysg))
            boots.append(metric(sub.loc[np.concatenate([idx[k] for k in pick])]))
        bt = pd.DataFrame(boots)
        for k, v in est.items():
            res.append((lab, k, v, bt[k].quantile(0.025), bt[k].quantile(0.975), len(sub), sub.game_id.nunique()))
    t = pd.DataFrame(res, columns=["scenario", "stat", "est", "lo", "hi", "player_games", "games"])
    t.round(3).to_csv(RES / "d6_player_shooting.csv", index=False)
    note("[players] " + "; ".join(f"{s.replace(chr(10), ' ')} {k} {e:+.2f} [{lo:+.2f},{hi:+.2f}]" for s, k, e, lo, hi, _, _ in res))

    fig, axes = plt.subplots(1, 3, figsize=(11, 4.6), sharey=True)
    labs = list(scen)
    y = np.arange(len(labs))[::-1]
    for ax, st in zip(axes, ["FG%", "3P%", "FT%"]):
        s = t[t.stat == st].set_index("scenario").loc[labs]
        cols = [GREY] + [BLUE, ORANGE, ORANGE, AQUA]
        ax.axvline(0, color=MUTED, lw=1)
        ax.hlines(y, s.lo, s.hi, color=cols, lw=2)
        ax.scatter(s.est, y, color=cols, s=60, zorder=3, edgecolor="white", lw=1.2)
        for yy, v, h in zip(y, s.est, s.hi):
            ax.text(h + 0.15, yy, f"{v:+.1f}", va="center", fontsize=8.5, color=INK)
        ax.set_title(st, fontsize=11, color=INK, loc="left", fontweight="bold")
        ax.set_xlim(-4.5, 4.5); frame(ax, "x")
        ax.set_xlabel("pct. points vs. her own road average", fontsize=8.5, color=MUTED)
    axes[0].set_yticks(y); axes[0].set_yticklabels(labs, fontsize=9, color=INK)
    n = t[t.stat == "FG%"].set_index("scenario").player_games
    titled(fig, "Player shooting: are tired legs visible in the box score?",
           "Each player is compared with her own road shooting that season (that game left out). Free throws have no defender, so they are the cleanest fatigue test.\n"
           f"Player-games with 10+ minutes, regular seasons 2003-2026 (normal road n={n.iloc[0]:,}; late west n={n.iloc[1]:,}). Lines: 95% bootstrap confidence.")
    fig.subplots_adjust(left=0.16, wspace=0.12, bottom=0.14, top=1 - 1.75 / fig.get_figheight())
    save(fig, "11_player_shooting.png")


# ---------------------------------------------------------------- 7. playoffs + charter era + home court trend
def playoffs_and_eras(d):
    po = d[d.season_type == 3].copy()
    # Playoff series are fixed matchups, so team/opponent fixed effects can't separate travel from home court.
    # Instead: one row per game, home win ~ visitor's time-zone distance + regular-season strength gap.
    reg = d[d.season_type == 2].groupby("team_season").net_rtg.mean()
    h = po[po.is_home == 1].copy()
    h["gap"] = h.team_season.map(reg) - h.opp_season.map(reg)
    vis = d[["game_id", "team_id", "tz_vs_home"]].rename(columns={"team_id": "opponent_team_id", "tz_vs_home": "vtz"})
    h = h.merge(vis, on=["game_id", "opponent_team_id"], how="left")
    h["far"] = (h.vtz.abs() >= 2).astype(int)
    h = h.dropna(subset=["gap"])
    m = smf.ols("win ~ far + gap", h).fit(cov_type="cluster", cov_kwds={"groups": h.season.astype(str) + h.team_id.astype(str) + h.opponent_team_id.astype(str)})
    c, lo, hi, p = coef(m, "far")
    near_raw, far_raw = h[h.far == 0].win.mean(), h[h.far == 1].win.mean()
    mr = smf.ols("win ~ far + gap", d[(d.season_type == 2) & (d.is_home == 1)].merge(vis, on=["game_id", "opponent_team_id"]).assign(
        gap=lambda x: x.team_season.map(reg) - x.opp_season.map(reg), far=lambda x: (x.vtz.abs() >= 2).astype(int))).fit(cov_type="HC1")
    note(f"[playoffs] home win%: visitor within 1 zone {near_raw:.1f} (n={int((h.far == 0).sum())}), visitor 2-3 zones away {far_raw:.1f} (n={int(h.far.sum())}); "
         f"adjusted for strength gap: {c:+.1f} pts (CI {lo:+.1f} to {hi:+.1f}, p={p:.2f}). Same model, regular season: {mr.params.far:+.1f} (p={mr.pvalues.far:.2f})")

    r = d[d.season_type == 2].copy()
    r["post"] = (r.season >= 2024).astype(int)
    r["w_late_pre"] = r.w_late * (1 - r.post); r["w_late_post"] = r.w_late * r.post
    r["e_first_pre"] = r.e_first * (1 - r.post); r["e_first_post"] = r.e_first * r.post
    m, _ = an.fit(r, "win", ["w_late_pre", "w_late_post", "w_norm", "e_early", "e_norm", "day_away"])
    m2, _ = an.fit(r, "win", ["e_first_pre", "e_first_post"])
    note("[charter] late-west win effect pre-2024 {:+.1f} (p={:.2f}, n={}), 2024+ {:+.1f} (p={:.2f}, n={}); first game after east flight pre {:+.1f} (p={:.2f}) post {:+.1f} (p={:.2f}, n={})".format(
        m.params.w_late_pre, m.pvalues.w_late_pre, int(r.w_late_pre.sum()), m.params.w_late_post, m.pvalues.w_late_post, int(r.w_late_post.sum()),
        m2.params.e_first_pre, m2.pvalues.e_first_pre, m2.params.e_first_post, m2.pvalues.e_first_post, int(r.e_first_post.sum())))

    eras = [(2003, 2009, "2003-09"), (2010, 2016, "2010-16"), (2017, 2023, "2017-23"), (2024, 2026, "2024-26\n(charters)")]
    rows = []
    for k, lab in [("w_late", "Late body-clock tip on a West trip"), ("e_first", "First game after flying 2-3 zones east")]:
        terms = []
        for e0, e1, el in eras:
            r[f"{k}_{e0}"] = r[k] * r.season.between(e0, e1); terms.append(f"{k}_{e0}")
        extra_terms = ["w_norm", "e_early", "e_norm", "day_away"] if k == "w_late" else []
        me, _ = an.fit(r, "win", terms + extra_terms)
        for (e0, e1, el), t_ in zip(eras, terms):
            c, lo, hi, p = coef(me, t_); rows.append((lab, el, c, lo, hi, p, int(r[t_].sum())))
    t = pd.DataFrame(rows, columns=["scen", "era", "c", "lo", "hi", "p", "n"]); t.round(3).to_csv(RES / "d7_era_trend.csv", index=False)
    note("[eras] " + "; ".join(f"{s_[:9]} {e.replace(chr(10), ' ')} {c:+.1f} (p={p:.2f}, n={n})" for s_, e, c, lo, hi, p, n in rows))
    fig, axes = plt.subplots(1, 2, figsize=(10, 4.8), sharey=True)
    for ax, (lab, col) in zip(axes, [("Late body-clock tip on a West trip", BLUE), ("First game after flying 2-3 zones east", ORANGE)]):
        s_ = t[t.scen == lab].reset_index(drop=True)
        x = np.arange(len(s_))
        ax.bar(x, s_.c, 0.62, color=[col, col, col, AQUA])
        ax.errorbar(x, s_.c, yerr=[s_.c - s_.lo, s_.hi - s_.c], fmt="none", ecolor=INK, elinewidth=1)
        for xi, row in s_.iterrows():
            v = row.c
            ax.text(xi - 0.29, v + (0.5 if v > 0 else -0.5), f"{v:+.1f}", ha="left", va="bottom" if v > 0 else "top", fontsize=9.5, color=INK, fontweight="bold")
        ax.set_xticks(x); ax.set_xticklabels([f"{e}\n{n} games" for e, n in zip(s_.era, s_.n)], fontsize=8.5, color=INK)
        ax.axhline(0, color=MUTED, lw=1); ax.set_title(lab, fontsize=10.5, color=INK, loc="left", fontweight="bold")
        frame(ax)
    axes[0].set_ylabel("Change in road win % (pct. points)", fontsize=9, color=MUTED)
    axes[0].set_ylim(-20, 15)
    titled(fig, "The jet-lag penalty was big in the 2000s - and had faded by 2017, before charter flights",
           "Change in road win % vs. a normal road game (same team & season, opponent strength removed). Black lines: 95% confidence.\n"
           "Charters (2024-) are not the main explanation: the drop came earlier. Better sleep/recovery science and travel logistics are candidates.")
    fig.subplots_adjust(wspace=0.08)
    save(fig, "14_era_trend.png")

    h = r[r.is_home == 1].groupby("season").win.mean()
    note("[home] home win% 2003-07 {:.1f}, 2008-15 {:.1f}, 2016-23 {:.1f}, 2024-26 {:.1f}".format(
        h.loc[2003:2007].mean(), h.loc[2008:2015].mean(), h.loc[2016:2023].mean(), h.loc[2024:].mean()))
    fig, ax = plt.subplots(figsize=(8.4, 4.2))
    ax.plot(h.index, h.values, "-o", color=BLUE, lw=2, ms=5, mec="white")
    z = np.polyfit(h.index, h.values, 1)
    ax.plot(h.index, np.polyval(z, h.index), color=MUTED, lw=1, ls=(0, (4, 3)))
    ax.axhline(50, color=MUTED, lw=0.8)
    ax.axvspan(2023.5, 2026.5, color=AQUA, alpha=0.12, lw=0)
    ax.text(2025, 61.5, "full-time\ncharter flights", ha="center", fontsize=8.5, color=INK)
    ax.text(2020, 46.5, "2020 bubble\n(no data)", ha="center", fontsize=7.5, color=MUTED)
    ax.annotate(f"{h.iloc[0]:.0f}%", (h.index[0], h.iloc[0]), xytext=(0, -14), textcoords="offset points", fontsize=9, color=INK, ha="center")
    ax.annotate(f"{h.iloc[-1]:.0f}%", (h.index[-1], h.iloc[-1]), xytext=(6, 0), textcoords="offset points", fontsize=9, color=INK, va="center")
    ax.set_ylim(45, 68); ax.set_ylabel("Home team win %", fontsize=9, color=MUTED)
    frame(ax)
    titled(fig, "Home-court advantage has been shrinking for 20 years",
           f"Regular-season home win %, by season. Dashed: trend ({z[0] * 10:+.1f} pct. points per decade).\n"
           "Travel getting easier is one candidate explanation (along with style of play, parity and officiating).")
    save(fig, "12_home_court_trend.png")


# ---------------------------------------------------------------- 8. who travels most
def fig_travel_load(d):
    y = d[(d.season == d.season.max()) & (d.season_type == 2)].copy()
    first = y.sort_values("tip_utc").groupby("team_id").head(1)
    g = y.groupby("team_location").agg(km=("km_from_prev", "sum"), tz=("tz_from_prev", lambda v: v.abs().sum()), games=("game_id", "size"))
    g = g.sort_values("km")
    g.round(0).to_csv(RES / "d8_travel_load_latest.csv")
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(10, 5.2), sharey=True)
    yy = np.arange(len(g))
    ax1.barh(yy, g.km / 1000, color=BLUE, height=0.62)
    ax2.barh(yy, g.tz, color=ORANGE, height=0.62)
    for yi, v, t in zip(yy, g.km / 1000, g.tz):
        ax1.text(v + 0.4, yi, f"{v:.0f}k", va="center", fontsize=8.5, color=INK)
        ax2.text(t + 0.4, yi, f"{t:.0f}", va="center", fontsize=8.5, color=INK)
    ax1.set_yticks(yy); ax1.set_yticklabels(g.index, fontsize=9, color=INK)
    ax1.set_xlabel("Kilometres flown between games", fontsize=9, color=MUTED)
    ax2.set_xlabel("Time-zone hours crossed", fontsize=9, color=MUTED)
    frame(ax1, "x"); frame(ax2, "x")
    titled(fig, f"Who carries the heaviest travel load? ({int(d.season.max())} regular season)",
           "Sum of city-to-city flights between consecutive games (estimated from the schedule; the first trip of the season is not counted).")
    fig.subplots_adjust(left=0.14, wspace=0.08)
    save(fig, "13_travel_load.png")
    note("[load] " + ", ".join(f"{i} {r.km / 1000:.0f}k km/{r.tz:.0f}h" for i, r in g.iloc[::-1].iterrows()))


def main():
    d = add_scenarios(all_games())
    fig_zones(d)
    fig_clock(d)
    fig_quarters(d)
    fig_scatter(d)
    fig_teams(d)
    players(d)
    playoffs_and_eras(d)
    fig_travel_load(d)
    (RES / "deep_dive_notes.txt").write_text("\n".join(NOTES) + "\n")


if __name__ == "__main__":
    main()
