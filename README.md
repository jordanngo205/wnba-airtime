# WNBA Airtime: does flying across time zones change how teams play?

**Question.** Does travel make WNBA teams play worse? Here that means distance, time zones, and what
time the game starts *on the visiting team's body clock*. Take a game in LA: a 4pm PT tip is 7pm back
in Toronto or New York, while a 7pm PT tip is 10pm there. Is a team "sleepy" in the late case? And is
flying east harder than flying west? The idea came from the NFL game in Australia.

**Interactive page:** <https://claude.ai/artifact/2obwS9zAgU8MqRcPKcm91S>. It has:

* a flight map of any team's season that you can "play";
* a travel board (km, zone changes, back-to-backs, 3-in-4s, rest edge) for every season since 2003;
* charts of the findings below.

## The short answer

1. **Jet lag used to cost road teams, and it mostly disappeared around 2017.** From 2003 to 2016,
   a late body-clock tip after flying west cost visitors **8–9 points of win chance**. The first game
   after flying 2–3 zones east cost **6–8 points**. From 2017 on, both are near zero. The drop came
   *before* full-time charter flights started in 2024, so charters aren't the main explanation.
2. **The raw numbers mislead.** East Coast teams win only 35% on West Coast trips, against 45% for
   West Coast teams on East Coast trips. That looks like a jet-lag story, but it mostly reflects
   West-based teams being stronger for 20 years (53% overall win rate against 49%). Compare each team
   with itself in the same season and both directions are **40%**.
3. **Players don't shoot worse after travel.** Each player is compared with their own road shooting
   that season. FG%, 3P% and **FT%** are unchanged after late west trips, early east trips, the first
   game after flying east, and road back-to-backs. FT% is the cleanest test because no one is guarding
   the shooter. Every 95% range includes zero.
4. **No tired-legs fade.** Late-tip visitors don't fall apart in the 4th quarter. Each quarter's margin
   is within ±0.35 points of normal.
5. **Distance alone does nothing measurable.** Every extra 1,000 km flown changes net rating by
   −0.29 (p = 0.22). No franchise is significantly hurt by distance.
6. **Single-season, single-team travel charts are noise.** The NBA write-up we were sent fits one
   regression line per team for one season. Fit the same lines with game order shuffled at random and
   they swing just as much: SD 4.60 real against 4.63 shuffled.
7. **Home-court advantage keeps shrinking, but not because of travel.** Home teams won 61% in 2003–15
   and 54% in 2024–26. The drop is the same whether the visitor flew across the country or came from
   next door.
8. **Rest matters less than you'd think.** Playing on less rest than the opponent is worth about
   ±0.4 points of margin, which is not significant. 3-in-4 stretches happen in about 5% of games, and
   5-in-7 never does.
9. **Playoffs.** Home teams win 68% against visitors 2–3 zones away and 62% against nearby visitors.
   Adjusted for team strength that gap is +6.7 points (p = 0.10). It is suggestive, not proven.

![era](figures/14_era_trend.png)
![raw vs fair](figures/05_raw_vs_fair_zones.png)
![tip on the body clock](figures/06_body_clock_tip.png)
![player shooting](figures/11_player_shooting.png)
![distance](figures/08_distance_scatter.png)
![noise](figures/10_single_season_noise.png)
![home court](figures/12_home_court_trend.png)
![2026 travel load](figures/13_travel_load.png)

Other figures:

* `figures/07_quarters.png`: quarter by quarter;
* `figures/09_team_scatter.png`: one panel per franchise;
* `figures/01`–`04`: exposure and the first-round models.

## Data

* **Source:** ESPN WNBA schedules, team box scores and player box scores, from the
  [sportsdataverse-data](https://github.com/sportsdataverse/sportsdataverse-data/releases) releases.
* **Sample:** regular-season games from 2003 to 2026, which is **5,045 games (10,090 team-games)**.
  The 2020 single-site bubble is dropped. Playoff games are analysed separately.
* **Time and place:** tip times come in UTC. Each venue city has its own time zone, so Arizona's lack
  of daylight saving and Toronto are handled correctly. From that we get:
  * the local tip time;
  * the tip time on the visitors' **home clock**;
  * the tip time on a **modelled body clock**, which adapts about 1.5 h a day after flying west and
    1 h a day after flying east.
* **Travel:** flights are inferred from the sequence of game cities as great-circle km. The first trip
  from home counts.

## Performance variables

| Group | Variables |
|---|---|
| Result | win, point margin |
| Efficiency | net / offensive / defensive rating (per 100 possessions) |
| Shooting (fatigue-sensitive) | eFG%, 3P%, FT%; player FG%, 3P%, FT%, points, turnovers against the player's own road average |
| Ball control / effort | turnover %, offensive rebound %, pace |
| Late-game fade | half and quarter margins (quarters from 2006) |

## Method

Comparisons are "fair": OLS with **team-season and opponent-season fixed effects**. Each team is
compared with itself in the same season, against an opponent of known strength. Controls are home
court, own back-to-back and opponent back-to-back. Standard errors are clustered by game. The baseline
is a road game played within one zone of home.

Player shooting is compared with each player's own leave-one-out road average that season, with
bootstrap ranges by game.

## Are the sites we were sent usable?

* **hoopsnightly.com/rest-and-travel**: a great presentation (flight map, animated counters, leader
  cards, heat-coloured board), and the interactive page borrows its style. It is NBA only, and its
  pages couldn't be fetched from the build environment, so none of its numbers are used.
* **hoopsmenu.com/nba/travel**: good schedule metrics (miles, zones, B2B, 3-in-4, 4-in-6, 5-in-7,
  rest edge, hardest stretches). The travel board here computes the WNBA versions. It is NBA only and
  wasn't fetchable, so its metrics are known only from screenshots.
* **NBA-Travel-Time-Performance-Impact (PDF)**: the regression-line-with-band chart is a nice format
  and is reused for figure 08. The analysis itself is weak:
  * it covers one season, about 20 road games per team;
  * there are no controls for opponent or team strength;
  * its "OffRtg" is per 100 field-goal attempts;
  * its league-wide slope is flat.

  Figure 10 shows that per-team lines like these are indistinguishable from noise.
* **josedv82/airball**: an R package of NBA schedule metrics. It has no WNBA data, but its density
  flags (B2B, 3-in-4, 4-in-5, 5-in-7) are the right definitions and are used here.

## Checked against Leota et al. (2026)

Leota, Miller, Czeisler, Cook, Mascaro, Smithies, Nelthropp & Facer-Childs, *Sports Medicine – Open* 12:94 (2026) studied WNBA travel for 2007–2024. They report that home teams that had just flown east lost by more, and that away teams that had flown more miles in the past week let in more points. `src/06_leota_replication.py` rebuilds their setup on our data: jet lag defined their way, miles in the past 7 days, games in the past 10 days, the previous game's margin, the win % gap and tip time. It uses a mixed model with team-season and opponent-season effects.

| | Paper | Our data, same years | 2007–16 | 2017–23 | 2024–26 |
|---|---|---|---|---|---|
| Average margin, home after flying east | +0.69 | +0.66 | | | |
| Average margin, away after flying west | −3.41 | −3.43 | | | |
| Home flew east (std. beta) | −0.15, p = .049 | −0.14, p = .073 | | | |
| Home flew east (points) | | −2.1, p = .075 | **−3.2, p = .031** | −0.6 | +1.6 |
| Away, points let in per 1,000 miles | +0.37 | +0.32, p = .068 | | | |
| Away margin per 1,000 miles | | | −0.46 (mixed p = .025) | ~0 | ~0 |

What this means:
- **The data match the paper.** The raw averages agree to within a tenth or two of a point.
- **Their headline effects point the same way here but are borderline** (p ≈ .07 rather than < .05). Small changes in which games are included are enough to move a result like this across the line.
- **Both effects come from 2007–16.** After 2017 they shrink to nothing, which fits our own finding that jet-lag penalties faded before full-time charter flights arrived. Pooling 2007–24 averages over a real effect and a later absence of one.
- **One new 2024–26 signal:** away teams that had just flown east lost by 3.9 points more (p = .022). That rests on only 78 games and is one result out of many tested, so treat it as something to watch, not a finding.
- **Home court is shrinking in both studies:** about −0.5 points of home margin per season.

Outputs: `results/r1_leota_replication.csv`, `results/r1_leota_notes.txt`, `data/web/leota.json` (Finding 07 on the page).

## Caveats

* Tip times are set for TV, so late West Coast tips aren't random. The fixed effects absorb team and
  opponent quality, but not every confounder.
* Travel days and flight times are **inferred** from game dates. Real departure and arrival times
  aren't public.
* Many comparisons were tested. Treat p ≈ 0.05 as a hint, and give more weight to patterns that repeat
  across eras.

## Reproduce

```bash
pip install -r requirements.txt
python src/01_fetch.py       # raw parquet -> data/raw (not committed)
python src/02_build.py       # -> data/processed/team_games.csv
python src/03_analyze.py     # first-round models -> results/m*.csv, figures/01-04
python src/04_deep_dive.py   # deep dive -> results/d*.csv, figures/05-14
python src/05_web_export.py  # data files for the interactive page -> data/web/*.json
python src/06_leota_replication.py  # replication of Leota et al. 2026 (~8 min) -> results/r1_*, data/web/leota.json
```

The interactive page itself is in `web/` (`index.html`, `app.js`, `basemap.js`).
