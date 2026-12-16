"""Download ESPN WNBA schedules + team box scores (sportsdataverse releases) into data/raw."""
import pathlib
import urllib.request

BASE = "https://github.com/sportsdataverse/sportsdataverse-data/releases/download"
RAW = pathlib.Path(__file__).resolve().parents[1] / "data" / "raw"
SEASONS = range(2003, 2027)  # team box scores start in 2003

if __name__ == "__main__":
    RAW.mkdir(parents=True, exist_ok=True)
    for y in SEASONS:
        for url, name in [
            (f"{BASE}/espn_wnba_team_boxscores/team_box_{y}.parquet", f"tb_{y}.parquet"),
            (f"{BASE}/espn_wnba_schedules/wnba_schedule_{y}.parquet", f"sch_{y}.parquet"),
        ]:
            out = RAW / name
            if not out.exists():
                urllib.request.urlretrieve(url, out)
                print("downloaded", name)
