# Stage 4 plan: the larger network with the person's own record

Status: **final, to be registered on 27 December 2026 before any download; not run.** No one on this project has downloaded or opened the glucose files named below. Only descriptions, people counts, file sizes and the authors' public code were read.
After registration this file and the code named in it do not change. The test is run once and reported whatever it shows.

## Why
In an exploratory benchmark on 19 open type 1 cohorts (docs/BENCHMARK_PLAN.md) the two-number model warned no better than a simple line with a 10-minute look-ahead (+0.2 points, 0.0 to 0.3).
The larger network with the person's own record did best: in the eight later cohorts, 7.0 points more lows caught than that line (5.0 to 9.0), and 78% of people with lows at 0.80 to 1.25 times the number expected, against 39% with two numbers.
That combination was chosen after the scores were seen. It needs a test on data it has not met.

## Model (frozen, nothing is fitted)
risk = r x (O + 10) / (E + 10), kept between 0.000001 and 0.999.
- r: risk of a low within 30 minutes from the larger network, 4 h of 5-minute readings, trained on Stage 1 only. `results/frozen-larger-gru.npz`, SHA-256 3649e27036ab749c98fa6c47dd8e161af4afb0c8377dc659619a3e7ea4d0dc80.
- O: this person's earlier decision points followed by a low. E: how many the network expected. Only points whose 30 minutes had already passed count.

Compared with:
- **Line:** the last 15-minute change continued for 10 minutes. The look-ahead was chosen on Stage 1.
- **Two numbers:** `results/frozen-models.json`, SHA-256 5eddc8a6e646a4cecb64ad43fadc6e439d1a440398a2e52d0ff4f5a7eb13dc8a.
- **Two numbers with own record** (`results/frozen-own-record.json`, SHA-256 af75d3024ed94ef2beca3a03b0ff758d356335c4e4e9104dbcb22f52fd3f99d3) and **the network alone**: described only.

## Data
| Set | People | Length | Source |
|---|---|---|---|
| CTR3, closed-loop pilot (NCT02137512) | 30 adults | 13.5 patient-years in all | MetaboNet 1.3, one file, 17 MB |
| OhioT1DM | 12 | 1.8 patient-years in all | MetaboNet 1.3, one file, 3 MB |
| SIESTA, Argentina (CONICET Digital 11336/238329) | 5 | 28 days | MetaboNet 1.3, one file, 1 MB; CC BY-NC-SA 2.5 AR |
| PhysioCGM | 10 adults | up to 17 days | figshare 28136294 (doi:10.6084/m9.figshare.28136294), CC0, ten raw zips, 9 GB; only the glucose file in each is read |

The first three are listed for direct download at metabo-net.org, for non-commercial research and education (checked 27 December 2026). That site states that the data use agreement of OhioT1DM has been lifted. The change in version 1.3 concerns only a training and test label of CTR3, which is not used here.

Looked at and left out: ACCEDE (South Africa), T1DEXI, DiaTrend, T1DiabetesGranada and OpenAPS need an application. UCHTT1DM (3 to 8 days) and an Irish study of 7 teenagers (7 days) are too short, because the own record starts on day 8. D1NAMO and T1GDUJA were already used in training.

**Reading.** Only person, time, glucose and study name are read. CTR3, OhioT1DM and SIESTA follow the rules of docs/OWN_RECORD_CONFIRMATION.md. PhysioCGM is a Dexcom export: rows marked EGV, with Low and High kept as 39 and 401. Its layout was taken from the authors' public code, not from the data. Slots, decision points, lows, false alerts and the limit of 42 days per person are as in docs/ANALYSIS_PLAN.md (osf.io/96wap). Points count from 7 days after a person's first reading, with at least 288 earlier ones. People with less than a day of points that count are left out.
**Copies.** Before any score, each person is compared with all opened cohorts. Anyone who shares readings (rule in docs/BENCHMARK_PLAN.md) is left out and counted. If two people in the new sets share readings, the one with fewer readings is left out.
**Structure check.** It shows people, readings, spacing and units, never lows. A reading error found there may be fixed and is logged. A set that cannot be obtained or read by these rules is left out before any score, and named.
**Needed for a verdict:** CTR3, and at least 40 people in all. Otherwise the results are described without a verdict.

## Tests
All people are analysed together, with one alert threshold for everyone. 95% intervals come from 2,000 resamples of people within each set. The random-effects method of Stages 2 and 3 is not used for the verdicts, because four sets of 5 to 30 people cannot show how much clinics differ.

1. **Better warnings than a well-set simple alert.** Lows caught at the false alerts of an 80 mg/dL alarm, model minus line: at least 5 points, and the interval above 0.
2. **Risk right on average.** Observed/expected: the whole interval within 0.80 to 1.25.
3. **Risk right for more people than two numbers.** Spread between people (SD of the log of each person's own observed/expected, people with at least 5 lows expected by the two-number risk), model minus two numbers: the interval below 0.

"Confirmed" needs all three. If only some pass, each is reported as it falls and no overall claim is made.

## Described only
Each set alone (with at least 20 lows); the tests without each set in turn; model minus the network alone and minus two numbers with own record; lows caught at 1, 2 and 3 false alerts a day; warning time; AUROC, average precision, Brier score, calibration slope; share of people within 0.80 to 1.25 and within 0.5 to 2; net benefit at risks of 5, 10, 20 and 30%.

## Chance of passing
1,000 draws of as many people, for about as many days, from the eight later cohorts (`scripts/stage4_power.py`, `results/stage4-power.json`):

| Sets used | Test 1 | Test 2 | Test 3 | All three |
|---|---|---|---|---|
| All four (57 people) | 84% | >99% | >99% | 84% |
| CTR3 and OhioT1DM (42) | 80% | 99% | >99% | 79% |
| CTR3 only (30; no verdict would be given) | 70% | 92% | >99% | 67% |

The two-number model, which has no real advantage over the line, passed test 1 in none of the draws. These chances are optimistic: the model was chosen on the same cohorts, and the new sets use other and older sensors.

## What a result would allow
- **Confirmed:** the paper may say that a frozen network with the person's own record caught more lows than a well-set simple alert in recorded data, and gave better risk figures. The app may add it only after a separate safety review.
- **Not confirmed:** the benchmark result stays exploratory, and the paper says that the test did not support it.
- Neither shows that patients do better. That needs a prospective study.

## Limits known in advance
Few people, so a pass leaves the size of the gain uncertain. People with diabetes on closed loop make up at least half. Some CTR3 participants may also have joined later trials used for training; the copies check finds shared readings, not one person in two periods. CTR3, OhioT1DM and SIESTA were processed by others. The network needs 5-minute readings and a week of a person's past. No commercial alert is tested.

## Code
Nothing is fitted. `stage4.py` refuses to run without a public registration, with changed code or models, or a second time.

| File in `scripts/` | SHA-256 |
|---|---|
| `stage4.py` | 05711395a04557d3b64389a87fdda94b02c1222f1eb9455c86eeda55f15ba6c9 |
| `benchmark.py` | 81e790134b4537d4d0e2d246efd1c2727fb58ff90d3501665ed48dc07879c085 |
| `stage3.py` | 9484bc272f5a409a8e67ddc4cdc49a3764240b435f3487fbf1453d1d70ba72d3 |
| `own.py` | 0ee38e09cbe8b374063d2756744e42e425fa4a503411382a01f1f145d24bcf64 |
| `confirm.py` | 6401aed6b0b9f980c1d1c43788b34a33d2013cb953afd120940f75662d96f522 |
| `robust.py` | e8047f575165471bdbe2678d3490e19a1ce7e6d354042e22fd9c33c59108a8ad |
| `transport.py` | 2576d728cfb451d80e62e1ecc883e73b1d1d49364bf87f1112d082720ab768f7 |

**Self-test**, on invented files: every reading comes back exactly, no score uses a later reading, and a model with no gain or with risks twice too high fails.
**Rehearsal**, on opened cohorts written in the new layouts (IOBP2, FLAIR, AZT1D and BrisT1D; 51 people counted): the same results through the files as directly, the same scores as the benchmark, and all 51 people found as copies.
It also found two errors in the copies check, both corrected. In that one rehearsal the model missed test 1 (+3.8 points, 1.1 to 6.8) and passed the other two, so a miss is a real possibility. No limit was changed because of it.

SIESTA was added to the draft on 27 December 2026, before registration and before any data were seen, once its description had been found.
