"""Replicate Leota et al. (2026), Sports Medicine - Open 12:94, on our data, then extend it.

Paper: "Home-Court Advantage and the Associations of Travel and Jet Lag with Team Performance in the WNBA",
https://link.springer.com/article/10.1186/s40798-026-01067-0 (2007-2024 regular seasons, 3489 games).

Their definitions, rebuilt here:
  * miles7   : great-circle miles travelled into games played in the 7 days up to and including this game
  * jet lag  : |time zones moved since the previous game| minus rest days (days between games - 1);
               if >= 1 hour left, the game is "east" or "west" jet lag by direction, otherwise "none"
  * outcome  : point differential (also points scored and conceded)
  * covariates: local tip time (decimal hours), season win% differential (team - opponent),
                games in the prior 10 days, the team's previous-game point differential
  * model    : linear mixed model, random intercepts for team-season and opponent-season,
               home and away games fitted separately; standardized betas (outcome and continuous predictors in SD units)

We report their spec on their seasons, then the same spec on 2007-2026, by era, and a stricter
fixed-effects version (each team against itself within the season, as in 03_analyze.py).
"""
import json
import pathlib
import warnings

import numpy as np
import pandas as pd
import statsmodels.api as sm
import statsmodels.formula.api as smf

warnings.filterwarnings("ignore")
ROOT = pathlib.Path(__file__).resolve().parents[1]
RES = ROOT / "results"
KM_TO_MI = 0.621371


def build():
    d = pd.read_csv(ROOT / "data" / "processed" / "team_games.csv", parse_dates=["local_date"])
    d = d[(d.season_type == 2) & (d.game_type == "STD")].copy()
    d = d.sort_values(["team_season", "local_date", "tip_utc"])
    g = d.groupby("team_season", sort=False)

    # jet lag, as in the paper: time zones moved since the previous game, less rest days (1 h a day)
    rest = d.rest_days - 1
    left = d.tz_from_prev.abs() - rest
    d["jetlag"] = np.where(d.tz_from_prev.isna() | (left < 1), "none", np.where(d.tz_from_prev > 0, "east", "west"))

    # miles travelled into games in the last 7 days (this game's trip included), and games in the prior 10 days
    def windows(s):
        dates = s.local_date.values.astype("datetime64[D]")
        km = s.km_from_prev.fillna(0).values
        m7, g10 = [], []
        for i, t in enumerate(dates):
            m7.append(km[(dates > t - np.timedelta64(7, "D")) & (dates <= t)].sum())
            g10.append(int(((dates >= t - np.timedelta64(10, "D")) & (dates < t)).sum()))
        return pd.DataFrame({"miles7": np.array(m7) * KM_TO_MI, "g10": g10}, index=s.index)
    d = d.join(pd.concat([windows(s) for _, s in g]))
    d["prev_margin"] = g.margin.shift(1)
    wp = d.groupby("team_season").win.mean()
    d["winpct_diff"] = d.team_season.map(wp) - d.opp_season.map(wp)
    d["conceded"] = d.opponent_team_score
    d["scored"] = d.team_score
    return d


def zs(x):
    return (x - x.mean()) / x.std()


def mixed(s, y):
    """Their model: standardized outcome and continuous predictors, jet lag as a 3-level factor (ref = none),
    random intercepts for team-season and opponent-season (crossed, as variance components)."""
    t = s.dropna(subset=[y, "prev_margin", "local_tip", "winpct_diff"]).copy()
    for c in [y, "miles7", "local_tip", "winpct_diff", "g10", "prev_margin"]:
        t["z_" + c] = zs(t[c].astype(float))
    t["one"] = 1
    f = f"z_{y} ~ z_miles7 + C(jetlag, Treatment('none')) + z_local_tip + z_winpct_diff + z_g10 + z_prev_margin"
    m = smf.mixedlm(f, t, groups="one", vc_formula={"ts": "0 + C(team_season)", "os": "0 + C(opp_season)"}).fit(reml=True)
    return m, t


def fe(s, y):
    """Stricter check: team-season and opponent-season fixed effects (win% differential is absorbed), raw units."""
    t = s.dropna(subset=[y, "prev_margin", "local_tip"]).copy()
    X = pd.concat([
        pd.DataFrame({"miles7_1000": t.miles7 / 1000, "east": (t.jetlag == "east").astype(float), "west": (t.jetlag == "west").astype(float),
                      "local_tip": t.local_tip, "g10": t.g10, "prev_margin": t.prev_margin}),
        pd.get_dummies(t.team_season, prefix="t", drop_first=True, dtype=float),
        pd.get_dummies(t.opp_season, prefix="o", dtype=float),
    ], axis=1)
    X = X.drop(columns=list("o_" + t.groupby("season").opp_season.min()))
    m = sm.OLS(t[y].astype(float), sm.add_constant(X)).fit(cov_type="cluster", cov_kwds={"groups": t.game_id.values})
    return m, t


TERMS = {"z_miles7": "7-day miles", "C(jetlag, Treatment('none'))[T.east]": "eastward jet lag", "C(jetlag, Treatment('none'))[T.west]": "westward jet lag"}
FE_TERMS = {"miles7_1000": "7-day miles (per 1,000)", "east": "eastward jet lag", "west": "westward jet lag"}


def run(d, label, years, rows):
    s0 = d[d.season.between(*years) & (d.season != 2020)]
    for side, s in (("home", s0[s0.is_home == 1]), ("away", s0[s0.is_home == 0])):
        for y in ["margin", "conceded", "scored"]:
            m, t = mixed(s, y)
            for k, lab in TERMS.items():
                ci = m.conf_int().loc[k]
                rows.append(dict(sample=label, model="mixed (paper)", side=side, outcome=y, term=lab, beta=m.params[k], lo=ci[0], hi=ci[1], p=m.pvalues[k],
                                 n=len(t), n_term=int((t.jetlag == lab.split("ward")[0]).sum()) if "jet" in lab else len(t)))
            if y == "margin":
                m, t = fe(s, y)
                for k, lab in FE_TERMS.items():
                    ci = m.conf_int().loc[k]
                    rows.append(dict(sample=label, model="fixed effects, points", side=side, outcome=y, term=lab, beta=m.params[k], lo=ci[0], hi=ci[1], p=m.pvalues[k],
                                     n=len(t), n_term=int((t.jetlag == k).sum()) if k in ("east", "west") else len(t)))


if __name__ == "__main__":
    d = build()
    notes = []
    paper = d[d.season.between(2007, 2024) & (d.season != 2020)]
    notes.append(f"[sample] 2007-2024 excl. 2020: {paper.game_id.nunique()} games (paper: 3489), {len(paper)} team-games")

    # raw means of point differential by jet lag, like the paper's Fig. 4
    means = paper.groupby(["is_home", "jetlag"]).margin.agg(["mean", "std", "count"]).round(2)
    notes.append("[means] point differential by jet lag (paper: home east +0.69, none +2.55, west +4.04; away east -1.94, none -2.50, west -3.41)\n" + means.to_string())

    rows = []
    run(d, "2007-2024 (paper's seasons)", (2007, 2024), rows)
    run(d, "2007-2026", (2007, 2026), rows)
    for lab, yrs in [("2007-2016", (2007, 2016)), ("2017-2023", (2017, 2023)), ("2024-2026 (charters)", (2024, 2026))]:
        run(d, lab, yrs, rows)
    out = pd.DataFrame(rows)
    out.to_csv(RES / "r1_leota_replication.csv", index=False, float_format="%.4f")

    # points-per-1,000-miles for away teams, the paper's headline (+0.37 points conceded)
    s = paper[paper.is_home == 0].dropna(subset=["prev_margin", "local_tip"])
    raw = smf.mixedlm("conceded ~ I(miles7/1000) + C(jetlag, Treatment('none')) + local_tip + winpct_diff + g10 + prev_margin",
                      s.assign(one=1), groups="one", vc_formula={"ts": "0 + C(team_season)", "os": "0 + C(opp_season)"}).fit()
    k = "I(miles7 / 1000)"
    notes.append(f"[away conceded per 1,000 miles, raw units] {raw.params[k]:+.2f} pts (95% CI {raw.conf_int().loc[k,0]:+.2f} to {raw.conf_int().loc[k,1]:+.2f}, p={raw.pvalues[k]:.3f}); paper: +0.37")

    # home-court advantage trend, their seasons and ours
    hw = d[d.is_home == 1].groupby("season").win.mean().mul(100)
    for a, b in [(2007, 2024), (2007, 2026)]:
        x = hw.loc[a:b].drop(2020, errors="ignore")
        slope = np.polyfit(x.index, x.values, 1)[0]
        notes.append(f"[home court] {a}-{b}: slope {slope:+.2f} pts of home win% per season; first {x.iloc[0]:.1f}, last {x.iloc[-1]:.1f}")
    notes.append("[home win% by season] " + ", ".join(f"{s}: {v:.1f}" for s, v in hw.items()))

    show = out[(out.outcome == "margin") | ((out.outcome == "conceded") & (out.term.str.startswith("7-day")))]
    notes.append("[models]\n" + show.assign(beta=show.beta.round(3), lo=show.lo.round(3), hi=show.hi.round(3), p=show.p.round(3))
                 [["sample", "model", "side", "outcome", "term", "beta", "lo", "hi", "p", "n_term", "n"]].to_string(index=False))
    (RES / "r1_leota_notes.txt").write_text("\n\n".join(notes) + "\n")

    # rows for the interactive page: the fixed-effects estimates (points of margin) by era
    web = out[(out.model == "fixed effects, points") & out.term.isin(["eastward jet lag", "7-day miles (per 1,000)"])
              & out["sample"].isin(["2007-2024 (paper's seasons)", "2007-2016", "2017-2023", "2024-2026 (charters)"])].copy()
    web["sample"] = web["sample"].str.replace(" (paper's seasons)", " (paper)", regex=False).str.replace(" (charters)", "", regex=False)
    web = web.round({"beta": 3, "lo": 3, "hi": 3, "p": 4})[["sample", "side", "term", "beta", "lo", "hi", "p", "n_term", "n"]]
    meta = [{"label": "06_leota_replication.py", "value": pathlib.Path(__file__).read_text(), "type": "code", "lang": "python"},
            {"label": "Input", "value": "data/processed/team_games.csv (built by src/02_build.py)"},
            {"label": "Note", "value": "Leota et al. (2026) Sports Medicine - Open 12:94, rebuilt on our data. Points of margin, team-season and opponent-season fixed effects, SEs clustered by game."}]
    (ROOT / "data" / "web" / "leota.json").write_text(json.dumps({"rows": web.to_dict("records"), "meta": meta}))
    print("\n\n".join(notes))
