# Stage 5 plan: does the network warn earlier in new people?

Status: **final text of 30 December 2026, written for public registration, not run.** No one on this project has downloaded or opened the glucose files named below. Only the public record, the list of files and search summaries of the paper were read; none showed a glucose result.
Nothing is downloaded before this plan is public. After registration this file and the code named in it do not change. The test is run once and reported whatever it shows.

## Why
At the same number of false alerts, the larger network with the person's own record flagged 12.5 points more lows at least 30 minutes ahead than a trend alert set for early notice (11.4 to 13.6, 19 cohorts; `docs/DEPTH_CHECKS.md`).
In the four Stage 4 sets the gain was 13.2 points (9.4 to 17.1). Both were looked at after the main results were known. Only a test planned beforehand, in people nobody here has seen, can confirm it.

## Question
At the false alerts of an 80 mg/dL alarm, does the frozen network with the person's own record flag more lows at least 30 minutes ahead than a trend alert set for early notice?

## Methods compared (frozen, nothing is fitted)
- **Network with own record:** as in `docs/STAGE4_PLAN.md`: r x (O + 10) / (E + 10). `results/frozen-larger-gru.npz`, SHA-256 3649e27036ab749c98fa6c47dd8e161af4afb0c8377dc659619a3e7ea4d0dc80.
- **Trend alert for early notice:** the last 15-minute change continued for 15 minutes. This look-ahead was the best for early notice on Stage 1.

## Data
OU-DATASET, Obuda University, Hungary (doi:10.6084/m9.figshare.30455546.v1; paper doi:10.1038/s41597-026-08271-3). 21 people with type 1 diabetes on multiple daily injections, about 8 weeks each, 269,182 glucose readings. One CSV file per person, direct download.
All earlier cohorts named in our paper were opened before; this one was not. It is small, but it comes from another country and from people on injections.

**Licence.** CC BY 4.0 in the DOI record (DataCite, read 30 December 2026). The figshare page itself shows no licence. The authors are credited.

**People.** The figshare text says 22 participants, the paper 21, and there are 21 files for single people. The files decide. The file of everyone together is not read. A file without a glucose column is left out and counted.

**Column names.** They are not public outside the files, so they cannot be fixed here. What is fixed is how they are found, in this order after registration:
1. `stage5.py look` lists column names, how full each column is, the words in it, and the pattern of its entries with every digit shown as 9. It prints no glucose value.
2. A layout file, `results/stage5-layout.json`, names the time and glucose columns, the unit, the time format (date and time may be in two columns) and, if one column marks the kind of row, the word for a sensor reading. Sensor glucose is used, never finger-stick values or a filled-in copy. If two columns fit, the one whose number of readings is nearest the paper's 269,182 is used.
3. `stage5.py check` shows people, readings, spacing and unit. If the number of readings is more than 5% from the paper's, the reason is written in the layout file.
4. The layout file is committed publicly before the test. The script refuses to run otherwise. No code changes. If the files cannot be read this way, the test is not done, and that is reported.

**Reading.** Low and High are kept as 39 and 401; numbers from 18 to 38 and 402 to 630 become 39 and 401, others are dropped and counted. Values in mmol/L become whole mg/dL. Only elapsed time is used, so the time zone does not matter.

**Rules.** Slots, decision points, lows, false alerts and the limit of 42 days per person are as in `docs/ANALYSIS_PLAN.md`. Points count from day 8, with at least 288 earlier ones. People with less than a day of points that count are left out. Anyone who shares readings with an opened cohort is left out and counted.
None of the steps before the test counts lows; the list of words may only show that a file uses the word "Low".

## The one test
Lows flagged 30 to 60 minutes ahead, network with own record minus trend alert, each at the false alerts of the 80 mg/dL alarm. One threshold for everyone. 95% interval from 2,000 resamples of people.

**Confirmed:** at least 5 points, and the interval above 0. **Not confirmed:** anything else.
**No verdict:** fewer than 15 people or fewer than 100 lows. The results are then only described.

## Described only
The network alone and the two-reading model against the same trend alert; lows caught at all; observed/expected; warning time.

## Chance of passing
500 draws of 21 people with five scored weeks, each from one opened cohort (`scripts/stage5.py power`, `results/stage5-power.json`):

| Drawn from | Confirmed | No verdict |
|---|---|---|
| All 19 cohorts | 76% | 5% |
| The eight later cohorts | 97% | 0% |
| All 19, only 15 people | 69% | 13% |
| All 19, only 20 days | 66% | 6% |

The two-reading model, which has no such gain, passed in about 1% of draws. These chances are optimistic: the gain was first seen in the same cohorts, and the new people use another sensor and other treatment.

## What a result would allow
- **Confirmed:** the paper may say that the early notice was repeated in a registered test in one new group. The app is not changed: that needs a separate safety review.
- **Not confirmed:** the paper says so next to every mention of early notice.
- Neither shows that patients do better, or that people can use the extra time. That needs a prospective study.

## Limits known in advance
One group of about 21 people from one country, so a pass leaves the size of the gain uncertain and says little about other clinics. The trend alert is an imitation, not a commercial product. Lows that people prevented count as false alerts for every method.

## Code
Nothing is fitted. `stage5.py` refuses to run without a public registration, with changed code or models, without a committed layout file, or a second time.

| File | SHA-256 |
|---|---|
| `scripts/stage5.py` | b219e4be9d18b6be363fa3259d58b038eb50a8e22580fe38a9f1ee2dd6671a3f |
| `scripts/stage4.py` | 05711395a04557d3b64389a87fdda94b02c1222f1eb9455c86eeda55f15ba6c9 |
| `scripts/benchmark.py` | 81e790134b4537d4d0e2d246efd1c2727fb58ff90d3501665ed48dc07879c085 |
| `scripts/stage3.py` | 9484bc272f5a409a8e67ddc4cdc49a3764240b435f3487fbf1453d1d70ba72d3 |
| `scripts/own.py` | 0ee38e09cbe8b374063d2756744e42e425fa4a503411382a01f1f145d24bcf64 |
| `scripts/confirm.py` | 6401aed6b0b9f980c1d1c43788b34a33d2013cb953afd120940f75662d96f522 |
| `scripts/robust.py` | e8047f575165471bdbe2678d3490e19a1ce7e6d354042e22fd9c33c59108a8ad |
| `scripts/transport.py` | 2576d728cfb451d80e62e1ecc883e73b1d1d49364bf87f1112d082720ab768f7 |
| `results/frozen-larger-gru.npz` | 3649e27036ab749c98fa6c47dd8e161af4afb0c8377dc659619a3e7ea4d0dc80 |
| `results/frozen-models.json` | 5eddc8a6e646a4cecb64ad43fadc6e439d1a440398a2e52d0ff4f5a7eb13dc8a |
| `results/frozen-own-record.json` | af75d3024ed94ef2beca3a03b0ff758d356335c4e4e9104dbcb22f52fd3f99d3 |

**Self-test**, on invented files in two layouts (both units, date and time in one column or two, words for low and high, a file without glucose, heart-rate rows between, shuffled rows): every reading comes back exactly, and a wrong unit is refused. Equal scores give no gain, a score that knows only the next 15 minutes fails, one that knows the next hour passes.
**Rehearsal**, on 30 opened people (AZT1D and SIESTA) written as the new files: the same numbers through the files as directly, and all 30 found as copies. It is not a result.
