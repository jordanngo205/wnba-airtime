"""Build one row per team-game with travel, time-zone, body-clock and performance variables."""
import glob
import pathlib
import re
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"

# city -> (lat, lon, IANA tz)
CITY = {
    "Arlington": (32.73, -97.11, "America/Chicago"),
    "Atlanta": (33.76, -84.40, "America/New_York"),
    "Auburn Hills": (42.70, -83.25, "America/Detroit"),
    "Baltimore": (39.29, -76.61, "America/New_York"),
    "Boston": (42.37, -71.06, "America/New_York"),
    "Bradenton": (27.50, -82.57, "America/New_York"),
    "Brooklyn": (40.68, -73.98, "America/New_York"),
    "Charlotte": (35.23, -80.84, "America/New_York"),
    "Chicago": (41.85, -87.65, "America/Chicago"),
    "Cleveland": (41.50, -81.69, "America/New_York"),
    "College Park": (33.65, -84.45, "America/New_York"),
    "Dallas": (32.78, -96.80, "America/Chicago"),
    "Detroit": (42.34, -83.05, "America/Detroit"),
    "Duluth": (34.00, -84.14, "America/New_York"),
    "Elmont": (40.71, -73.72, "America/New_York"),
    "Everett": (47.98, -122.20, "America/Los_Angeles"),
    "Fairfax": (38.83, -77.31, "America/New_York"),
    "Glenview": (42.07, -87.79, "America/Chicago"),
    "Hartford": (41.77, -72.68, "America/New_York"),
    "Houston": (29.75, -95.36, "America/Chicago"),
    "Indianapolis": (39.76, -86.16, "America/Indiana/Indianapolis"),
    "Las Vegas": (36.10, -115.17, "America/Los_Angeles"),
    "Long Beach": (33.78, -118.11, "America/Los_Angeles"),
    "Los Angeles": (34.04, -118.27, "America/Los_Angeles"),
    "Miami": (25.78, -80.19, "America/New_York"),
    "Minneapolis": (44.98, -93.28, "America/Chicago"),
    "Montreal": (45.50, -73.57, "America/Toronto"),
    "New York": (40.75, -73.99, "America/New_York"),
    "Newark": (40.73, -74.17, "America/New_York"),
    "Phoenix": (33.45, -112.07, "America/Phoenix"),
    "Portland": (45.53, -122.67, "America/Los_Angeles"),
    "Sacramento": (38.65, -121.52, "America/Los_Angeles"),
    "Saint Paul": (44.94, -93.10, "America/Chicago"),
    "San Antonio": (29.43, -98.44, "America/Chicago"),
    "San Francisco": (37.77, -122.39, "America/Los_Angeles"),
    "San Jose": (37.33, -121.90, "America/Los_Angeles"),
    "Seattle": (47.62, -122.35, "America/Los_Angeles"),
    "Tempe": (33.42, -111.93, "America/Phoenix"),
    "Toronto": (43.64, -79.38, "America/Toronto"),
    "Tulsa": (36.15, -95.99, "America/Chicago"),
    "Uncasville": (41.49, -72.09, "America/New_York"),
    "Vancouver": (49.28, -123.11, "America/Vancouver"),
    "Washington": (38.90, -77.02, "America/New_York"),
    "White Plains": (41.03, -73.77, "America/New_York"),
}
# ESPN team "location" -> home city (franchise IDs persist across relocations, names do not)
TEAM_CITY = {
    "Connecticut": "Uncasville", "Indiana": "Indianapolis", "Minnesota": "Minneapolis",
    "Dallas": "Arlington", "Golden State": "San Francisco",
}
ADAPT_WEST, ADAPT_EAST = 1.5, 1.0  # hours of body-clock shift per day after flying west / east


def city_of_team(loc):
    return TEAM_CITY.get(loc, loc)


def utc_offset(ts_utc, tz):
    return ts_utc.tz_convert(ZoneInfo(tz)).utcoffset().total_seconds() / 3600


def haversine(a, b):
    la1, lo1, la2, lo2 = map(np.radians, [a[0], a[1], b[0], b[1]])
    h = np.sin((la2 - la1) / 2) ** 2 + np.cos(la1) * np.cos(la2) * np.sin((lo2 - lo1) / 2) ** 2
    return 6371 * 2 * np.arcsin(np.sqrt(h))


def load():
    sch = pd.concat([pd.read_parquet(f) for f in sorted(glob.glob(str(RAW / "sch_*.parquet")))])
    tb = pd.concat([pd.read_parquet(f) for f in sorted(glob.glob(str(RAW / "tb_*.parquet")))])
    sch = sch[(sch.status_type_completed == True) & sch.type_abbreviation.ne("ALLSTAR")]  # noqa: E712
    sch = sch[sch.home_location.map(city_of_team).isin(CITY) & sch.away_location.map(city_of_team).isin(CITY)]
    sch = sch.drop_duplicates("game_id")
    return sch, tb


def build():
    sch, tb = load()
    g = pd.DataFrame({
        "game_id": sch.game_id.astype(int),
        "season": sch.season.astype(int),
        "season_type": sch.season_type.astype(int),
        "game_type": sch.type_abbreviation,
        "tip_utc": pd.to_datetime(sch["date"], utc=True),
        "home_loc": sch.home_location, "away_loc": sch.away_location,
    })
    # venue city: ESPN's venue city when present, else the home team's city
    vc = sch.venue_address_city.where(sch.venue_address_city.isin(CITY), sch.home_location.map(city_of_team))
    g["venue_city"] = vc.values
    g["venue_off"] = [utc_offset(t, CITY[c][2]) for t, c in zip(g.tip_utc, g.venue_city)]
    g["local_tip"] = (g.tip_utc.dt.hour + g.tip_utc.dt.minute / 60 + g.venue_off) % 24
    g["local_date"] = (g.tip_utc + pd.to_timedelta(g.venue_off, unit="h")).dt.date

    # linescores arrive as stringified lists. Pre-2006 games were two halves, later ones four quarters.
    def scores(ls):
        return [float(v) for v in re.findall(r"'value': ([0-9.]+)", str(ls))]

    for side in ("home", "away"):
        ls = [scores(x) for x in sch[f"{side}_linescores"].values]
        for q in range(4):
            g[f"{side}_q{q + 1}"] = [x[q] if len(x) >= 4 else np.nan for x in ls]
        g[f"{side}_h1"] = [x[0] + x[1] if len(x) >= 4 else (x[0] if len(x) >= 2 else np.nan) for x in ls]

    box = tb.rename(columns={"team_home_away": "ha"})
    box["game_id"] = box.game_id.astype(int)
    num = ["team_score", "opponent_team_score", "field_goals_made", "field_goals_attempted",
           "three_point_field_goals_made", "three_point_field_goals_attempted", "free_throws_made",
           "free_throws_attempted", "offensive_rebounds", "defensive_rebounds", "total_turnovers", "fouls"]
    box[num] = box[num].apply(pd.to_numeric, errors="coerce")
    box["tov"] = box.total_turnovers
    box["poss_own"] = box.field_goals_attempted - box.offensive_rebounds + box.tov + 0.44 * box.free_throws_attempted
    opp = box[["game_id", "team_id", "poss_own", "defensive_rebounds"]].rename(
        columns={"team_id": "opponent_team_id", "poss_own": "poss_opp", "defensive_rebounds": "opp_drb"})
    box["opponent_team_id"] = box.opponent_team_id.astype(int)
    opp["opponent_team_id"] = opp.opponent_team_id.astype(int)
    box = box.merge(opp, on=["game_id", "opponent_team_id"], how="left")
    box["poss"] = (box.poss_own + box.poss_opp) / 2

    d = box.merge(g, on="game_id", how="inner", suffixes=("", "_g"))
    d = d[(d.poss > 50) & (d.season != 2020)].copy()  # drop broken box rows and the 2020 single-site bubble
    d["is_home"] = (d.ha == "home").astype(int)
    d["team_city"] = d.team_location.map(city_of_team)
    d["team_season"] = d.team_id.astype(str) + "_" + d.season.astype(str)
    d["opp_season"] = d.opponent_team_id.astype(str) + "_" + d.season.astype(str)

    # outcomes
    d["margin"] = d.team_score - d.opponent_team_score
    d["win"] = (d.margin > 0).astype(int)
    d["ortg"] = 100 * d.team_score / d.poss
    d["drtg"] = 100 * d.opponent_team_score / d.poss
    d["net_rtg"] = d.ortg - d.drtg
    d["efg"] = 100 * (d.field_goals_made + 0.5 * d.three_point_field_goals_made) / d.field_goals_attempted
    d["fg3_pct"] = 100 * d.three_point_field_goals_made / d.three_point_field_goals_attempted
    d["ft_pct"] = (100 * d.free_throws_made / d.free_throws_attempted).where(lambda x: x <= 100)
    d["tov_pct"] = 100 * d.tov / d.poss_own
    d["orb_pct"] = 100 * d.offensive_rebounds / (d.offensive_rebounds + d.opp_drb)
    d["pace"] = d.poss
    for k in ("q1", "q2", "q3", "q4", "h1"):
        d[f"{k}_margin"] = np.where(d.is_home == 1, d[f"home_{k}"] - d[f"away_{k}"], d[f"away_{k}"] - d[f"home_{k}"])
    d["h2_margin"] = d.margin - d.h1_margin  # includes OT

    # travel + body clock, walking each team's season in order
    d = d.sort_values(["team_season", "tip_utc"]).reset_index(drop=True)
    d["home_off"] = [utc_offset(t, CITY[c][2]) for t, c in zip(d.tip_utc, d.team_city)]
    cols = {k: [] for k in ["rest_days", "km_from_prev", "tz_from_prev", "body_off", "game_no"]}
    for _, grp in d.groupby("team_season", sort=False):
        prev = None
        for n, r in enumerate(grp.itertuples(), 1):
            here = CITY[r.venue_city]
            if prev is None:
                rest, km, tzp = np.nan, np.nan, np.nan
                body = r.home_off
                days = 0.5 if r.venue_off != r.home_off else 0
            else:
                rest = (r.local_date - prev.local_date).days
                km = haversine(CITY[prev.venue_city], here)
                tzp = r.venue_off - prev.venue_off
                body = prev_body
                days = max(rest - 0.5, 0)  # assume the team reaches the next city mid-way through the day after a game
            gap = r.venue_off - body  # >0: venue is east of the body clock
            rate = ADAPT_EAST if gap > 0 else ADAPT_WEST
            body = body + np.sign(gap) * min(abs(gap), rate * days)
            cols["rest_days"].append(rest); cols["km_from_prev"].append(km); cols["tz_from_prev"].append(tzp)
            cols["body_off"].append(body); cols["game_no"].append(n)
            prev, prev_body = r, body
    for k, v in cols.items():
        d[k] = v

    d["tz_vs_home"] = d.venue_off - d.home_off            # + = playing east of home base
    d["body_lag"] = d.venue_off - d.body_off              # + = body clock still west of venue (flew east)
    d["home_clock_tip"] = (d.local_tip - d.tz_vs_home) % 24
    d["body_tip"] = (d.local_tip - d.body_lag) % 24
    d["new_zone"] = (d.tz_from_prev.fillna(d.tz_vs_home) != 0).astype(int)  # first game after changing time zone
    d["tip_ok"] = d.local_tip.between(10, 23).astype(int)
    d["b2b"] = (d.rest_days == 1).astype(int)

    keep = ["game_id", "season", "season_type", "game_type", "tip_utc", "local_date", "team_id", "team_location",
            "team_name", "opponent_team_id", "opponent_team_location", "team_season", "opp_season", "is_home",
            "venue_city", "team_city", "local_tip", "home_clock_tip", "body_tip", "tz_vs_home", "body_lag",
            "tz_from_prev", "km_from_prev", "rest_days", "b2b", "new_zone", "tip_ok", "game_no",
            "team_score", "opponent_team_score", "margin", "win", "ortg", "drtg", "net_rtg", "efg", "fg3_pct",
            "ft_pct", "tov_pct", "orb_pct", "fouls", "pace", "q1_margin", "q2_margin", "q3_margin", "q4_margin", "h1_margin", "h2_margin"]
    out = d[keep].copy()
    fl = out.select_dtypes("float").columns
    out[fl] = out[fl].round(3)
    (ROOT / "data" / "processed").mkdir(parents=True, exist_ok=True)
    out.to_csv(ROOT / "data" / "processed" / "team_games.csv", index=False)
    return out


if __name__ == "__main__":
    o = build()
    print(o.shape, o.season.min(), o.season.max())
