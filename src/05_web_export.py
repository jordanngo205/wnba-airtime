"""Export the datasets used by the interactive WNBA travel page (data/web/*.json, each {rows, meta})."""
import importlib.util
import json
import pathlib

import numpy as np
import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "web"
RES = ROOT / "results"
spec = importlib.util.spec_from_file_location("b", ROOT / "src" / "02_build.py")
b = importlib.util.module_from_spec(spec); spec.loader.exec_module(b)
CODE = pathlib.Path(__file__).read_text()
CODES = {"Arlington": "DAL", "Atlanta": "ATL", "College Park": "ATL", "Duluth": "ATL", "Brooklyn": "BKN", "New York": "NY", "Newark": "NJ",
         "White Plains": "WP", "Elmont": "ELM", "Chicago": "CHI", "Glenview": "CHI", "Uncasville": "CON", "Hartford": "HFD", "Indianapolis": "IND",
         "Las Vegas": "LV", "Los Angeles": "LA", "Long Beach": "LBC", "Minneapolis": "MIN", "Saint Paul": "STP", "Phoenix": "PHX", "Tempe": "TMP",
         "Seattle": "SEA", "Everett": "EVT", "Washington": "WAS", "Fairfax": "FFX", "Baltimore": "BAL", "San Francisco": "GS", "San Jose": "SJ",
         "Toronto": "TOR", "Montreal": "MTL", "Vancouver": "VAN", "Portland": "POR", "Detroit": "DET", "Auburn Hills": "DET", "Tulsa": "TUL",
         "San Antonio": "SA", "Dallas": "DAL", "Houston": "HOU", "Sacramento": "SAC", "Charlotte": "CHA", "Cleveland": "CLE", "Miami": "MIA",
         "Boston": "BOS", "Bradenton": "BRA"}


def dump(name, df, inputs, note):
    df = df.replace({np.nan: None})
    meta = [{"label": "05_web_export.py", "value": CODE, "type": "code", "lang": "python"},
            {"label": "Input", "value": inputs}, {"label": "Note", "value": note}]
    (OUT / f"{name}.json").write_text(json.dumps({"rows": df.to_dict("records"), "meta": meta}, default=str))
    print(name, len(df))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    d = pd.read_csv(ROOT / "data" / "processed" / "team_games.csv")
    d = d[(d.season_type == 2) & (d.game_type == "STD")].copy()
    d["ld"] = pd.to_datetime(d.local_date)
    d = d.sort_values(["team_season", "tip_utc"])
    # current franchise name, so relocated teams keep one label per season
    d["team"] = d.team_location
    opp = d[["game_id", "team_id", "rest_days"]].rename(columns={"team_id": "opponent_team_id", "rest_days": "opp_rest"})
    d = d.merge(opp, on=["game_id", "opponent_team_id"], how="left")
    d["tired"] = (d.rest_days < d.opp_rest).astype(int)   # less rest than the opponent
    d["rested"] = (d.rest_days > d.opp_rest).astype(int)

    # ---- legs: one flight per game (from the previous game's city; the first game from home)
    rows = []
    for _, g in d[d.season >= 2022].groupby("team_season", sort=False):
        prev = None
        for i, r in enumerate(g.itertuples(), 1):
            frm = prev.venue_city if prev is not None else r.team_city
            a, c = b.CITY[frm], b.CITY[r.venue_city]
            rows.append(dict(team=r.team, season=r.season, g=i, date=str(r.ld.date()), ha="home" if r.is_home else "away",
                             opp=r.opponent_team_location, frm=frm, to=r.venue_city, frm_code=CODES.get(frm, frm[:3].upper()),
                             to_code=CODES.get(r.venue_city, r.venue_city[:3].upper()), home_code=CODES.get(r.team_city, r.team_city[:3].upper()), flat=a[0], flon=a[1], tlat=c[0], tlon=c[1],
                             km=round(float(b.haversine(a, c))), tz=r.tz_vs_home,
                             tip_local=round(r.local_tip, 2), tip_home=round(r.home_clock_tip, 2), margin=int(r.margin), win=int(r.win)))
            prev = r
    legs = pd.DataFrame(rows)
    dump("legs", legs, "ESPN WNBA schedules + team box scores (sportsdataverse), 2022-2026 regular seasons",
         "km is the great-circle distance from the previous game's city (the first game flies from home). tz = venue zone minus home zone.")

    # ---- travel board (hoopsmenu-style), every season
    def board(g):
        g = g.sort_values("tip_utc")
        t = g.ld.values
        g3 = sum(((t <= x) & (t > x - np.timedelta64(4, "D"))).sum() >= 3 for x in t)
        trips, cur = [], []
        for r in g.itertuples():
            if r.is_home == 0:
                cur.append(r)
            elif cur:
                trips.append(cur); cur = []
        if cur:
            trips.append(cur)
        def trip_km(tr):
            pts = [tr[0].team_city] + [x.venue_city for x in tr] + [tr[0].team_city]
            return sum(b.haversine(b.CITY[p], b.CITY[q]) for p, q in zip(pts, pts[1:]))
        long_ = max(trips, key=lambda tr: (len(tr), trip_km(tr))) if trips else []
        first_km = b.haversine(b.CITY[g.team_city.iloc[0]], b.CITY[g.venue_city.iloc[0]])
        km = g.km_from_prev.fillna(0).sum() + first_km
        tzh = g.tz_from_prev.abs().fillna(0).sum() + abs(g.tz_vs_home.iloc[0])
        return pd.Series(dict(games=len(g), road=int((g.is_home == 0).sum()), km=round(km), km_per_game=round(km / len(g)),
                              tz_hours=round(tzh, 1), b2b=int(g.b2b.sum()), g3in4=int(g3),
                              long_trip_games=len(long_), long_trip_km=round(trip_km(long_)) if long_ else 0,
                              tired=int(g.tired.sum()), rested=int(g.rested.sum()), win_pct=round(100 * g.win.mean(), 1)))
    brd = d.groupby(["season", "team"]).apply(board, include_groups=False).reset_index()
    for c in ["games", "road", "km", "km_per_game", "b2b", "g3in4", "long_trip_games", "long_trip_km", "tired", "rested"]:
        brd[c] = brd[c].astype(int)
    dump("travel_board", brd, "ESPN WNBA schedules (sportsdataverse), 2003-2026 regular seasons (no 2020 bubble)",
         "Flights estimated city to city from the schedule, including the first trip from home. g3in4 = games that were the 3rd in 4 nights. tired / rested = games with fewer / more days of rest than the opponent.")

    # ---- findings (from 04_deep_dive.py results)
    z = pd.read_csv(RES / "d1_road_win_by_zone.csv")
    z["label"] = z.zone.map({-3: "3 zones west", -2: "2 zones west", -1: "1 zone west", 0: "Same zone", 1: "1 zone east", 2: "2 zones east", 3: "3 zones east"})
    dump("zones", z, "results/d1_road_win_by_zone.csv from src/04_deep_dive.py", "fair = OLS with team-season and opponent-season fixed effects, home court and back-to-backs; same-zone road win% is the baseline.")
    c = pd.read_csv(RES / "d2_win_by_body_clock_tip.csv"); c["tip"] = c.tip.str.replace("\n", " ")
    dump("clock", c, "results/d2_win_by_body_clock_tip.csv from src/04_deep_dive.py", "Road win% by tip-off time on the visitors' home clock, fair comparison; 5-8:45pm is the baseline.")
    e = pd.read_csv(RES / "d7_era_trend.csv"); e["era"] = e.era.str.replace("\n", " ")
    dump("eras", e, "results/d7_era_trend.csv from src/04_deep_dive.py", "Change in road win% (pct. points) vs a normal road game, by era.")
    p = pd.read_csv(RES / "d6_player_shooting.csv"); p["scenario"] = p.scenario.str.replace("\n", " ")
    dump("players", p, "results/d6_player_shooting.csv from src/04_deep_dive.py", "Shooting vs the player's own road average that season (that game left out); 95% bootstrap intervals.")
    t = pd.read_csv(RES / "d5_team_slopes.csv")
    dump("team_slopes", t, "results/d5_team_slopes.csv from src/04_deep_dive.py", "Net rating change per 1,000 km flown, each franchise's road games, all seasons.")
    h = d[d.is_home == 1].groupby("season").win.mean().mul(100).round(1).reset_index().rename(columns={"win": "home_win"})
    dump("home_court", h, "team_games.csv (built by src/02_build.py)", "Regular-season home win %.")


if __name__ == "__main__":
    main()
