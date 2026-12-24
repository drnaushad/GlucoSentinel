# Confirmation plan: a low-glucose risk that learns from the person's own past (Stage 3)

Status: **ready to register, not run** (24 December 2026). No one on this project has downloaded or opened the data below. Published summaries,
the download page (people per study, file sizes) and descriptions of the file layouts were read.
Register this file publicly before downloading. The test is run once and reported whatever it shows.

## Why
The registered Stage 2 test (osf.io/96wap) showed that the two-number risk of a low within 30 minutes ran too high in four new cohorts (observed/expected 0.62 to 0.73). In an exploratory analysis,
adding each person's own earlier lows brought it to 0.87 to 1.02. One of three pre-set conditions failed for lack of data, and all those cohorts had been opened before. The idea needs fresh data.

## Models (frozen, nothing is refitted)
log-odds = a + b x (log-odds of the two-number risk) + c x ln((O + k) / (E + k)). O: this person's earlier decision points followed by a low within 30 minutes; E: how many the two-number risk expected.
Only points whose 30 minutes had already passed count.
- **Main:** `frozen-own-record.json`, SHA-256 af75d3024ed94ef2beca3a03b0ff758d356335c4e4e9104dbcb22f52fd3f99d3. Learned from 1,710 people in 13 type 1 cohorts.
- **Second:** `frozen-own-record-outside.json`, SHA-256 d7d5f6533e25526e9e40118d4b9420c3e270b139112589bdcf4294f8368b4085. Learned from the 64 people in the five cohorts not run by the Jaeb Center,
  because some people may have joined several Jaeb trials. All three tests are repeated with it. The verdicts come from the main model; any disagreement is reported next to them.

## Data (Jaeb Center studies, as distributed by MetaboNet version 1.3, December 2026)
| Study | People (listed) | File at metabo-net.org |
|---|---|---|
| Loop Observational Study | 845 | Loop, parquet (whole, or its eight parts) |
| IOBP2, bionic pancreas trial | 332 | IOBP2, parquet |
| FLAIR, two closed-loop systems | 113 | FLAIR, parquet |
| DCLP5, closed loop in children | 100 | DCLP5, parquet |

The Jaeb Center's own site refused access on 24 December 2026. MetaboNet states that the Jaeb Center approved its use of these studies (doi:10.1177/19322968261441637). Its authors describe the licence as limited
to non-commercial research and education, with the Jaeb studies also under the Jaeb Center's terms of use (arXiv:2606.18640). This is non-commercial research. Both sources will be cited, with the statement that the Jaeb Center and the study groups did not review this analysis. No individual data will be shared. Checksums of the files are stored with the result. If a file cannot be obtained or its terms do not allow this use,
the test is run with the others; with fewer than three, no verdict is given.

**Reading.** All people are used; MetaboNet's training and test split is ignored. Only person, time, glucose and study name are read. MetaboNet has already put the readings on a 5-minute grid; its public code keeps the first reading
in each slot and fills no gaps, which is this project's own rule. It leaves out people with no insulin data. Readings outside the sensor's range may be stored as 40 and 400 and are used as they come. Values from 38 to 39 and from 401 to 402
are set to 39 and 401; other values outside 39 to 401 are dropped and counted. If more than 0.1% of times cannot be read, the script stops. A reading error found at the structure check, which shows no lows, may be fixed and is logged.

**A known risk in Loop.** That study stored glucose in mmol/L. MetaboNet's public code multiplies by 18.018 and may cut the result to a whole number, so a reading can be 1 mg/dL too low and a 70 can become a 69. Loop values with decimals are rounded
to whole mg/dL, which undoes the error. If Loop holds whole numbers only, all tests are repeated with 1 mg/dL added to every Loop reading from 40 to 399. In a rehearsal where every value was cut, lows rose by 8% and adding 1 restored the original count.

Slots, decision points, events, false alerts and the limit of 42 days per person are as in ANALYSIS_PLAN.md (osf.io/96wap). Decision points count from 7 days after a person's first reading and with at least 288 earlier ones.

## Tests
Both ways of pooling must agree: random effects (REML, Hartung-Knapp) and people resampled within each study. Otherwise the verdict is "not confirmed".
1. **Right on average in a new clinic.** Own-record observed/expected lies within 0.80 to 1.25 in at least three of the four studies (all three, if only three can be used), the 95% interval of the pooled value lies within 0.80 to 1.25,
   and no study that the two-number risk had within these limits falls outside them.
2. **Right for more people.** The spread between people (SD of the log of each person's own observed/expected, people with at least 5 lows expected by the two-number risk) is smaller than with two numbers:
   95% interval of the pooled difference below 0.
3. **No important loss of lows caught.** At the false alerts of an 80 mg/dL alarm, own-record minus two-number: lower 95% limit above -3 points. Three points keep 80% of the gain of about 15 that the two-number risk has over that alarm.

The app may use the own-record risk only if all three are confirmed and, where Loop holds whole numbers only, are confirmed again with 1 mg/dL added to Loop.

## Described only
The three tests without Loop; the same for the two-number risk; the prediction interval for a further study; test 3 with a margin of 2 points; each person's own observed/expected between 0.5 and 2; calibration slope; Brier score; results by week of record.

## Chance of passing
Every set of four from the 15 cohorts already opened was put through these tests (`results/stage3-power.json`): test 1 passed in 99.9%, test 2 in 100%, test 3 in 75%, all three in 75%. Among sets of cohorts with at least 100 people
all three passed in 100%. This is optimistic, because most of those cohorts trained the model.

## Changes to the draft, made before registration and before any data were seen
- Test 1 said "in none further from 1 than the two-number risk". A move from 1.02 to 0.97 would have failed it, which has no clinical meaning.
- Test 3 had a margin of 2 points. That would have passed in only 50% to 64% of the sets above without any real loss. It is still reported.
- The second model was added.
- The source changed from the Jaeb Center's own files to MetaboNet, and the Loop rule above was added.

## Limits known in advance
All four studies are from the US and mostly on closed loop. The data were processed by others, and the code used for this release may differ from the public code that was read. Data from the first Jaeb trials trained the main model. The model needs a week of a person's readings. The test cannot show that patients do better.

## Code
`scripts/stage3.py`, SHA-256 9484bc272f5a409a8e67ddc4cdc49a3764240b435f3487fbf1453d1d70ba72d3, with `scripts/own.py` (0ee38e09cbe8b374063d2756744e42e425fa4a503411382a01f1f145d24bcf64) and the registered
`transport.py`, `robust.py` and `confirm.py`. It was tested on invented files in the MetaboNet layout and rehearsed on Stage 1 data. Any later change is logged in docs/STAGE3_HASHES.md.
