# Confirmation plan: the own-record risk (Stage 3)

Status: **draft, 24 December 2026. Not registered, not run.** No one on this project has opened the glucose data of the cohorts below. Register this file publicly before
downloading them. The test is then run once and reported whatever it shows.

## Why
In an exploratory analysis ([OWN_RECORD_PLAN.md](OWN_RECORD_PLAN.md), `results/own-record.json`) adding each person's own earlier lows to the two-number risk brought observed/expected
closer to 1 in new cohorts. One of three pre-set conditions failed for lack of data (no loss in lows caught, limit 1 point). All cohorts had been opened before. It needs fresh ones.

## Model
`results/frozen-own-record.json`, SHA-256 af75d3024ed94ef2beca3a03b0ff758d356335c4e4e9104dbcb22f52fd3f99d3. Nothing is refitted.

## Data (Jaeb Center public data sets, https://public.jaeb.org; people as listed in arXiv:2601.11505)
| Cohort | People | Use |
|---|---|---|
| Loop Observational Study | 845 | do-it-yourself closed loop |
| IOBP2 | 332 | bionic pancreas trial |
| FLAIR | 113 | closed-loop trial, teenagers and young adults |
| DCLP5 | 100 | closed-loop trial, children |

To settle before registering: terms of use, exact files and versions, and whether anyone can also be in a Stage 1 Jaeb trial. If they can, the main result is repeated without the training
cohorts from the Jaeb Center. The reader for each file is written and rehearsed from the data dictionaries only.
Preparation, decision points, events, false alerts and the 42-day limit as in ANALYSIS_PLAN.md. Judged from day 8 with at least 288 earlier decision points, as in the exploratory analysis.

## Tests (each has its own verdict; both poolings, REML with Hartung-Knapp and people resampled within cohorts, must agree)
1. **Right on average in a new clinic.** Confirmed if own-record observed/expected lies within 0.80 to 1.25 in at least three of the four cohorts, and in none further from 1 than the two-number risk (log scale).
2. **Right for more people.** Each person's own observed/expected, among people with at least 5 expected lows. Confirmed if its spread (SD of the log) is smaller than with two numbers, 95% interval of the pooled difference below 0.
3. **No lows lost.** Lows caught at the false alerts of an 80 mg/dL alarm, own-record minus two-number. Confirmed if the lower 95% limit is above −2 points.

The app may use the own-record risk only if all three are confirmed.

## What we expect
About 3,200 lows are needed for test 3 (90% chance if there is no true difference); these cohorts should hold several times that. If they behave like the 15 cohorts seen so far, observed/expected of one new cohort
would fall between 0.86 and 1.10 (95% prediction interval; 0.57 to 1.42 for two numbers). Closed-loop systems are where this is most likely to fail: they change lows as they learn.

## Limits known in advance
All four cohorts are from the US and mostly on closed loop. The model needs a week of the person's readings. It cannot show that patients do better.
