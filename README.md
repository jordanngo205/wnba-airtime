# WNBA Airtime: time zones, tip times and the body clock

**Question.** Does it matter what time a game starts *on the away team's body clock*?
Example: Toronto plays in LA. A 4pm PT tip is 7pm in Toronto, which is normal. A 7pm PT tip is
10pm in Toronto, which is late. Do teams play worse in the late case? And is flying east or west harder?

Prompted by the NFL game in Australia, where one team arrived early and the other arrived late.
Earlier work on the NBA is listed under [Prior work](#prior-work).

## Data

* **Source:** ESPN WNBA schedules and team box scores, from the
  [sportsdataverse](https://github.com/sportsdataverse/wehoop-wnba-data) releases.
* **Sample:** regular-season games from 2003 to 2026. The 2020 single-site bubble is dropped, and so
  are All-Star, Commissioner's Cup final and playoff games. That leaves **5,045 games (10,090 team-games)**.
* **Time and place:** every tip time is in UTC. Each venue city has its own time zone, so Phoenix with
  no daylight saving and Toronto/Vancouver are handled correctly. From that we get the local tip time,
  the time on the away team's **home clock**, and the time on a **modelled body clock**. The body clock
  shifts about 1.5 h per day after flying west and 1 h per day after flying east, a standard
  jet-lag rule of thumb.

## Performance variables

| Group | Variables |
|---|---|
| Result | point margin, win |
| Efficiency | net / offensive / defensive rating (per 100 possessions) |
| Shooting (fatigue-sensitive) | eFG%, 3P%, FT% |
| Ball control / effort | turnover %, offensive rebound %, fouls, pace |
| Late-game fade | 1st-half vs 2nd-half margin, 4th-quarter margin (2006 onward, when quarters began) |

## Method

The model is OLS with **team-season and opponent-season fixed effects**, so each team is compared
with itself in the same season, against an opponent of known strength. Controls are home court, own
back-to-back and opponent back-to-back. Standard errors are clustered by game. The baseline is an away
game played within one zone of home.

## Findings (short version)

![exposure](figures/01_home_clock_exposure.png)

1. **The scenario you described is the normal case, not the exception.** When a team plays 2–3 zones
   west of home, **73%** of tips are 8:45pm or later on its home clock (7pm PT = 10pm ET). When a team
   plays 2–3 zones east, 74% of tips are 4–6pm on its home clock, and 18% are before 2pm.
2. **Distance from the home time zone has almost no effect on its own.** Teams playing 2–3 zones west
   or east are within ±0.1 point of the baseline (`results/m1_zones_from_home.csv`).
3. **Late body-clock tips on west trips show a small negative signal.** Compared with the baseline:
   * win probability is **−4.2 pts** (95% CI −7.7 to −0.7, p = 0.02);
   * margin is **−0.6 pts** (CI −1.5 to +0.3, not significant);
   * defensive rating is **+1.2** points allowed per 100 possessions (p = 0.04);
   * 4th-quarter margin is **−0.3 points per game**.

   West trips with a normal tip time are slightly *positive*, at +0.6 margin and +1.3 win pts.
   The direct comparison, late minus normal, is **−1.2 margin / −5.5 win pts (p ≈ 0.1–0.2)**.
   The direction fits your idea, but it is not significant at the usual 5% level.
4. **Flying east looks harder in the first game after the flight.** Teams in the first game after a
   2–3 zone eastward trip win **4.5 pts** less often (p = 0.01). On later games of the same stay the
   effect is about zero. Each hour of modelled *eastward* body-clock lag costs **−1.35 points of
   margin** (p = 0.03). For westward lag there is no effect. This direction matches the
   circadian-science result that advancing the clock (going east) is harder than delaying it.
5. **Early tips after flying east** (for example 1pm ET, which is 10am on a West Coast body clock)
   point negative, at −1.1 margin. With only 222 games the confidence interval is wide.

![tip](figures/03_body_clock_tip.png)
![tip-win](figures/04_body_clock_tip_win.png)

**Bottom line.** Effects are at most about 1 point of margin, or 4–5 points of win chance. They are
noisy, and with several tests run, a p of about 0.02 is suggestive rather than proof. The clearest
pattern is that **eastward travel hurts more than westward travel, mainly in the first game after
arrival**. There are hints that **late body-clock tips on West Coast trips** cost a few points of win
chance, mostly through defence and the 4th quarter.

## Caveats

* Schedule makers pick tip times for TV, so late West Coast tips are not random. The fixed effects
  absorb team and opponent quality, but not every confounder.
* Travel days are **inferred** from game dates. Team flight times and arrival days are not known.
  Charter flights, which became league-wide in 2024, may have reduced travel effects since then.
* Pre-2013 rows have no venue city, so the home team's city is used. Neutral-site games are kept with
  their real venue where ESPN lists it.

## Reproduce

```bash
pip install -r requirements.txt
python src/01_fetch.py     # downloads raw parquet to data/raw (not committed)
python src/02_build.py     # -> data/processed/team_games.csv
python src/03_analyze.py   # -> results/*.csv, results/summary.txt, figures/*.png
```

## Prior work

* <https://hoopsnightly.com/rest-and-travel>
* <https://hoopsmenu.com/nba/travel>
* [NBA travel-time performance impact (N. Wright)](https://github.com/nathanawright24/NBA-Travel-Time-Performance-Impact)
* [airball, NBA travel and schedule metrics (J. Fernandez)](https://github.com/josedv82/airball)
