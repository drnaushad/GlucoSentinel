# GlucoSentinel

[![tests](https://github.com/drnaushad/GlucoSentinel/actions/workflows/test.yml/badge.svg)](https://github.com/drnaushad/GlucoSentinel/actions/workflows/test.yml)

Will glucose fall below 70 mg/dL in the next 30 minutes? GlucoSentinel answers with a per-patient
forecast **and an honest, calibrated interval**, next to the international-consensus CGM report.

Research prototype, not a medical device.

## Open it
- **Project website** (what we found, for whom, and the limits): https://drnaushad.github.io/GlucoSentinel/about
- **In a browser:** https://drnaushad.github.io/GlucoSentinel/. Your files are read in your browser and never uploaded.
- **As an app on a phone or computer:** open that link and press “Install” at the top, or on an iPhone “Add to Home Screen” in the Share menu. On a computer it can then open CSV files directly (“Open with”). It then opens without internet too; with internet you always get the newest version.
- **No terminal:** double-click `GlucoSentinel.html`. One file, works offline on a computer. Rebuild it after any change with `node scripts/bundle.js`.
- **With live literature search or language models:** `node scripts/server.js`, then http://127.0.0.1:8000.

Four views: **One patient** (forecast, clinic brief, report), **My clinic** (who to look at first), **Quick check** (two typed readings, pocket card), **Evidence**.
Reads CSV exports of Dexcom Clarity, LibreView, Glooko and CareLink, and any file with a date-and-time column and a column named glucose. On 14 public sample files (English, German and Spanish; some real, some synthetic) the number of readings matches an independent count. Not yet tried on exports from a clinic. A file that is not a sensor record is refused, with the reason.

## My clinic: who to look at first
Load one CGM file per patient. People past a consensus limit for lows come first, then highs, then records too short to judge. A short record is never shown as "on target".
The lows-first rules were fixed before the test; the highs-first order was added after its first result. Method: rank 1,296 people in 7 type 1 cohorts on days 1–14, then see what happens on days 15–28 (`results/triage.json`).

| Order | Share of events below 54 in the first fifth of the list | Share of time above 250 |
|---|---|---|
| Lows first | **43% (41–46)** | 18% (17–20) |
| Highs first | 17% (15–20) | **36% (34–37)** |
| Highest average glucose | 14% (12–16) | 35% (34–37) |
| Highest GRI | 26% (23–29) | 34% (33–36) |

Chance is 20%. No single order finds both. More than half of serious events still happen further down the list. It has not been shown to improve outcomes.
Same data as the main study, so this is a check of the app, not a new validation cohort. Reproduce: `node scripts/triage.js data/diadata/work/csv28 --out results/triage.json`

## What it does
- **Did anything change?** The last 14 days against the 14 before, called only when it exceeds this person's own day-to-day swings. With nothing changed, time in range still moved 5 points or more in 53% of 1,025 people; this check called 2.8%. Reproduce: `node scripts/change.js data/diadata/work/csv28 --out results/change.json`
- **mg/dL or mmol/L everywhere**, set from the file; report period 14 (default), 30 or 90 days; targets for most adults or for older/high-risk adults in both views.
- **Consensus CGM report** — TIR/TBR/TAR, CV, GMI, GRI, level 1/2 hypoglycaemia events, AGP (ATTD 2019).
- **Three forecasters, one honest comparison** — ridge (linear), a neural network (1 hidden layer, 16 tanh units,
  Adam, early stopping, seeded so results reproduce) and their ensemble; inputs are level, 5–30 min trends and time of
  day. Optional population pre-training + per-patient fine-tuning (`ohio.js --pop`). Forecasts are capped at a
  physiological rate (5 mg/dL/min). "Compare all models" runs every variant on the same chronological split.
- **Calibrated, drift-aware uncertainty** — split-conformal interval; optional per-glucose-band (Mondrian) calibration
  so coverage holds in the hypo range, not only on average; adaptive conformal inference (Gibbs & Candès 2021) that
  self-corrects under drift; rolling 24-h coverage monitor with a drift warning. Alert when the lower edge crosses 70.
- **Validation you can see** — chronological train/calibrate/test, MAE vs no-change baseline, coverage vs nominal,
  coverage per glucose band and night/day, sensitivity/specificity/PPV for lows with raw counts.
- **Prediction stability** — bootstrap refits report how much individual forecasts move (MAPE) and how many alert
  decisions flip (CII); stable metrics do not guarantee stable predictions (GUSTO-1 study).
- **Clinical utility** — the alert fires when the calibrated risk of a low reaches a threshold you choose (5/10/20%,
  or the interval edge); decision curve, alarm burden (alerts / 24 h), risk calibration (Brier, slope, AUROC), average
  precision; leakage tripwire for near-perfect results.
- **Explainable** — occlusion attributions (exact for ridge, model-agnostic for the network).
- **Interpretation with or without an LLM** — built-in rule-based summary (offline, deterministic, no data leaves
  the browser) or Claude, GPT, Gemini, or all three side by side — the LLM writes the narrative from an
  aggregate summary; every number it states is checked against the computed metrics (unmatched ones highlighted),
  possible treatment advice is quoted, and a reply that was cut off, refused or empty is an error. Keys stay in a local server, never in the browser.
- **Private** — analysis runs in the browser; only the aggregate summary goes to an LLM, and only if you ask. Zero dependencies.

## Run
```bash
node --test                              # also runs on GitHub at every push
node scripts/evaluate.js                 # synthetic 28-day evaluation (JSON)
node scripts/evaluate.js my_cgm.csv --horizon 30 --alpha 0.1 --model ensemble --mondrian
node scripts/evaluate.js --compare                 # all models, same split
python3 -m http.server -d app 8000       # UI at http://localhost:8000
node scripts/ohio.js ~/data/OhioT1DM --models ridge,mlp,ensemble --pop --out results/ohio.json   # real-data benchmark
ANTHROPIC_API_KEY=.. OPENAI_API_KEY=.. GEMINI_API_KEY=.. node scripts/server.js   # UI + LLMs at :8000
node scripts/llm-bench.js --n 10                                # multi-LLM grounding benchmark
python3 -P scripts/shanghai-to-csv.py <figshare unzip dir> data/shanghai   # needs pandas, openpyxl, xlrd
node scripts/shanghai.js data/shanghai --stability 10 --out results/shanghai.json   # external validation (~1 min)
```

## Audit, 24 December 2026
Every item was reproduced before it was fixed and now has a test.
- A latest reading under 39 mg/dL was treated as missing; the quick check refused it as an input error; the two-reading panel could use a value 5 minutes old. The latest reading now always decides.
- The forecast panel could say "No low predicted" while glucose was already low.
- After a new file was opened, the previous patient's results (and any AI text) stayed on screen under the new name until training finished.
- 10.0 mmol/L counted as high and 13.9 as very high. Ranges now use whole mg/dL; readings keep full precision for the forecaster.
- `<40` and `>400` were dropped. Readings sent twice inflated sensor wear, up to double.
- The clinic list used the whole file, so a long quiet record hid a bad last fortnight. It now uses the last 14 days, as in its test.
- A low of exactly 2 hours was not counted as prolonged. Corrected results: 526 people flagged for serious lows (was 522); the shares in the table are unchanged.
- The local server crashed on a malformed address and accepted requests from other websites, which could have spent the API keys.
- A local copy asked Google for a font. It now contacts nobody unless you search or ask a language model.

The app sets out-of-range readings to 39 or 401; the study plan drops them. In RT-CGM, the only cohort where it matters, the gain is 12.4 points instead of 12.2 (`scripts/clip.py`).

### Second review, same day: reading files and the latest value
Found by reading 14 public sample exports and by trying to break each step. Each item was reproduced first and now has a test; the published result files (32,396 values) are unchanged.
- **Exports in other languages were misread.** One German Clarity file gave a mean glucose of 2,026 mg/dL; German LibreView files gave 0 or 1 reading. Columns are now recognised by what they hold.
- **Glooko writes "Low" and "High" as 0.1 and 111.1 mmol/L.** These were counted as 2 and 2,002 mg/dL, which moved GMI from 7.4% to 7.9% on one file. They now count as low and high; stray sensor codes are left out and the number is shown.
- **Fingersticks four times a day passed as 84% sensor wear and "Targets met".** A file of heart rates or weights was read as glucose. Both are now refused, with the reason.
- **A newer LibreView scan was ignored**, so the panel could say "No low predicted" while the scan was low or falling fast. A scan that is low, falling or after a gap now overrules the older forecast.
- With 1-minute data or two receivers, the newest reading could be dropped. It is now always kept.
- After a change from a 15-minute to a 5-minute sensor, the new sensor counted three times as much, and 45 minutes above 180 passed for 2 hours.
- A GRI of exactly 20, 40, 60 or 80 was put one zone too high. An event was called level 2 on a single reading below 54.
- "Eat a bedtime snack" was labelled "No treatment advice". A text is now called clean only if it holds no treatment word at all; sentences that look like advice are quoted.
- A language model's reply was limited to 800 tokens including its thinking, so it could arrive cut in half or empty and still look finished.
- If a slow file finished loading after a newer choice, it replaced it. Files that failed were not explained.

## Main study: do low-glucose warnings hold up in a new clinic? (open data only)
No hospital data needed. **1,702 people with type 1 diabetes, 11 cohorts, 47,658 patient-days, 34,401 lows** (DiaData, CC BY-NC 4.0), plus 97
people with type 2 (Shanghai). Every cohort is predicted by models trained only on the others. The plan was fixed and hashed before any glucose
value was opened: [docs/ANALYSIS_PLAN.md](docs/ANALYSIS_PLAN.md). Results: `results/transport.json`, `results/transport-extra.json`.

| Planned question | Answer |
|---|---|
| Value: at the false alerts of a plain 80 mg/dL alarm, how many more lows does a learned model catch? | +15.2 points for logistic regression (95% CI 13.0–17.4), +15.9 for a recurrent network (13.3–18.4); all 11 cohorts improve |
| Transport: are the risks right in the next clinic? | On average yes (observed/expected 0.99, 0.92–1.07). Expected range for a new clinic 0.76–1.28, just outside the pre-set 0.80–1.25, so **no** |
| Type 1 → type 2 | Fails: observed/expected 0.38 |
| Repair: how much local data? | 20 patients × 14 days brought ≥90% of draws within limits in 6 of 7 cohorts; in the closed-loop trial DCLP3 the figure was 84–88%. All 7 were already within limits before repair, and small samples (5 patients × 3 days) made them worse |

### Registered confirmation in four new cohorts (24 December 2026, run once)
90 people, 1,790 lows (AZT1D, T1D-UOM, BrisT1D, Meal Time). Models frozen beforehand. `results/confirmation.json`

| Registered test | Result (95% CI) | Verdict |
|---|---|---|
| 1. One-line rule against an 80 mg/dL alarm | +13.6 points of lows caught (10.4–16.7), but false alerts +0.06 per 24 h (−0.05 to 0.17); the rule required no increase | **Not shown** |
| 2. Two numbers against 80 mg/dL, equal false alerts | +14.8 points (12.1–17.6) | **Confirmed** |
| 3a. Planned network no more than 5 points better than two numbers | +1.0 (−3.1 to 5.1); the limit was missed by 0.1 point in one of the two poolings | **Not shown** (98% chance of passing was expected) |
| 3b. Larger network no more than 5 points better | +4.4 (2.4–6.5) | **Not shown**: the larger network is better |
| 4. Are the risks right? (descriptive) | Observed/expected 0.62, 0.65, 0.70, 0.73 | **No**: too high in all four, none within 0.80–1.25 |

Also: +12 points over an alarm at 75 mg/dL, +9 at 85, +7 at 90, +2 at 100; +20 for lows below 54 mg/dL; no clear gain at night or in notice of 30 min or more.
The models were not changed after these results. Why the risks ran high is not known.

### What Stage 1 found afterwards
These led to the registered tests above. The plan is public: [osf.io/96wap](https://osf.io/96wap), [doi:10.17605/OSF.IO/96WAP](https://doi.org/10.17605/OSF.IO/96WAP)
([docs/CONFIRMATION_PLAN.md](docs/CONFIRMATION_PLAN.md); details fixed before opening the data, and one logged reading fix: [docs/CONFIRMATION_UPDATE.md](docs/CONFIRMATION_UPDATE.md); script `scripts/confirm.py`):
- Two numbers (glucose now, change over 15 min) do as well as the planned network: network minus two-number −0.5 points (−1.4 to 0.4).
- One line of arithmetic, *now minus the last 15-min fall is below 70*, caught 79% of lows with 0.76 false alerts per 24 h; the 80 mg/dL alarm caught 70% with 0.92.
- **The gain depends on the alarm** (two-number model, equal false alerts): +22 points over an alarm at 75 mg/dL, +16 at 80, +10 at 85, +5 at 90, +2 at 100, +7 over a straight-line alarm.
- It is not explained by people who joined several trials (trained on 64 people from other centres: +17.3), nor by visible sensors (+16.5 where hidden), and it holds outside the US (+15.7, only 56 people). `results/robustness.json`
- **A larger network on 5-minute readings beats them** by 3.1 points (1.3 to 5.0), most in the closed-loop trials (PEDAP 9.2, DCLP3 5.8). Giving the simple model 5-minute readings recovers 1.0 of that (0.3 to 1.6). So: close to deep learning, not equal to it.
- **Later checks** (exploratory, [docs/DEPTH_CHECKS.md](docs/DEPTH_CHECKS.md), `results/depth.json`, `results/depth-early.json`): at equal false alerts the larger network with the own record flagged 12.5 points more lows at least 30 min ahead than a trend alert tuned for early notice (11.4 to 13.6; 13.2, 9.4 to 17.1, in the four Stage 4 datasets; 6.0, 0.4 to 12.9, in the registered Stage 5 test). The two-number model did not. Low readings and glucose speed in the first week predicted much of the error in the risk figures (18 of 19 cohorts within 0.80–1.25 after correction, 13 before); basal insulin just before did not.
- No gain at night for that rule; only about 40% of lows get ≥30 min notice; 10–20% of lows cannot be judged because readings were missing.

In the app: risk of a low in the next 30 min, both alarms on the loaded record, and a **clinic check** that tells a clinic whether the risks hold for its own patients.
```
python3 -P scripts/transport.py selftest
python3 -I scripts/transport.py prep MDB_5min_sampling_raw.zip <DiaData csv dir> <Shanghai csv dir> data/diadata/work
python3 -P scripts/transport.py fit data/diadata/work && python3 -P scripts/transport.py score data/diadata/work results/transport.json
python3 -P scripts/transport.py explore data/diadata/work results/transport-extra.json
python3 -I scripts/robust.py prep MDB_5min_sampling_raw.zip data/diadata/work
python3 -P scripts/robust.py fit data/diadata/work && python3 -P scripts/robust.py score data/diadata/work results/robustness.json   # needs a GPU
python3 -P scripts/transport.py freeze data/diadata/work results/frozen-models.json
python3 -P scripts/robust.py freeze data/diadata/work results/frozen-larger-gru.npz   # already frozen; refuses to overwrite
```

## What 594 published AI studies check, and what they leave out
`scripts/landscape.py` searched about 70 leading journals in Europe PMC (24 December 2026): 1,098 papers found, 594 kept, 506 of them original studies, 234 read in full.
The Evidence view has the map, a searchable list with DOI links and six questions to ask of any AI tool. Data: `results/landscape.json`.

| Reported in the study | Count |
|---|---|
| Tested on people from other places | 80 of 234 (34%) |
| Predicted risk checked against what happened, in studies predicting diabetes or its complications | 26 of 96 (27%) |
| Benefit weighed against harm or cost | 25 of 234 (11%) |
| Accuracy by sex, age or ethnicity | 13 of 234 (6%) |
| False alarms per day or week, in CGM forecasting studies (30 of 34 read only as abstracts) | 1 of 34 |
| People randomised to the AI tool or not, with results | 11 of 506 (2%) |

Exploratory. One AI reader coded the papers with word rules; every full-text "yes" for the first four rows was then read by eye. No second reader. Some misses remain, so true shares may be a little higher.
Journals were chosen by name, not by impact factor. This app has not been tested in a randomised trial either.

What this led to in the app:
- **Would they hold in the next clinic?** (My clinic) Each clinic saves its totals only, never readings. Three or more files give the average and the range to expect in a new clinic. Clinics with fewer than 20 long records are refused.
- **Does it work for everyone?** (Quick check) Observed against expected lows by age, sex and ethnicity (`scripts/equity.py`, exploratory). Groups ran from 0.88 to 1.08. Only 22 of 1,710 people were Asian.

### AI tools tested in patients, and a check for any model
- **AI tested in patients** (Evidence view): the 11 randomised trials in the map, read one by one, with the comparison, main result and limits. On their main result 5 did better than the comparison, 3 were no worse than clinicians or coaches, 3 do not settle it. None had loss of sight, amputation, heart disease or death as its main result. One AI reader; not a complete list. Data: `app/trials.js`.
- **All four checks** (other people, calibration, benefit, groups) were done by 2 of the 234 studies read in full.
- **Check a model** (Evidence view, `app/audit.js`): any CSV with a person, a predicted risk and what happened. It gives observed/expected, calibration slope, AUROC, net benefit and results by group, with intervals that resample whole people, and a report with TRIPOD+AI item numbers. Read in the browser, never uploaded. Estimates agree with scikit-learn. It cannot tell whether the people were new to the model.
- **Test a low warning** (Evidence view, `app/bench.js`): any CSV with a person, time, glucose and a model's score. The model, the 80 mg/dL alarm and a trend alert (last 15-minute change continued for 10 minutes) get the same number of false alerts; the page shows the lows each caught, whether the risks are right, and whether each person's own record would repair them. It gives the results of the Python study code in all 19 cohorts: lows caught within 0.3 points, observed/expected within 0.002 (`results/bench-check.json`, made by `scripts/bench-check.py` and `scripts/bench-check.js`). It cannot see whether the people were new to the model or whether a score used later readings.
- **One file, one person:** a glucose file whose person column names several people is refused, so they can never be blended into one report.

### Can a clinic correct the risk figure itself? Not reliably (exploratory)
Rules written before the run: [docs/CORRECTION_PLAN.md](docs/CORRECTION_PLAN.md). In each confirmation cohort the risk was shifted using the first 14 days of half of the people (8 to 14) and tested on later days of the others, 500 times.

| Cohort | Observed/expected before | After (middle value) | Halves within 0.80–1.25 after |
|---|---|---|---|
| AZT1D | 0.61 | 0.98 | 77% |
| T1D-UOM | 0.68 | 1.18 | 48% |
| BrisT1D | 0.67 | 0.87 | 66% |
| Meal Time | 0.76 | 1.13 | 76% |

The rule asked for 80% in three of four cohorts; none reached it (48% to 77%). The app therefore offers no correction. `python3 -I scripts/correct.py data/confirm results/correction.json`

### A risk that learns from the person's own past (confirmed in a registered test)
Two people with the same two readings do not have the same risk. The *own-record* model adds one input: how often this person's earlier points were followed by a low, against how often the two-number
risk expected it. Its four constants are learned from other people in other cohorts. Rules written before the run: [docs/OWN_RECORD_PLAN.md](docs/OWN_RECORD_PLAN.md); results: `results/own-record.json`.

| After 7 days of record | Two numbers | Plus own record |
|---|---|---|
| Observed/expected in a new cohort, 11 Stage 1 cohorts, 95% prediction interval | 0.70–1.39 | 0.87–1.12 |
| Observed/expected, AZT1D · T1D-UOM · BrisT1D · Meal Time | 0.60 · 0.67 · 0.68 · 0.74 | 0.87 · 1.00 · 0.89 · 1.02 |
| Lows caught at the false alerts of an 80 mg/dL alarm, change in points, 11 cohorts | | +0.1 (−0.8 to 1.1) |
| The same, four confirmation cohorts | | +1.4 (−3.3 to 6.2) |
| Type 2 diabetes (Shanghai), observed/expected | 0.24 | 0.59, still wrong |

**In this first, exploratory look two of the three pre-set conditions held; the third did not** (lower limit above −1 point in both sets; the four cohorts were too small). Control, added afterwards: with another
patient's past the clinic average is repaired about as well, but individual risks get worse (`results/own-record-control.json`). All these cohorts had been opened before. Scripts: `scripts/own.py`, `scripts/own_control.py`.

**Registered test (Stage 3), run once on 24 December 2026.** Plan public at [osf.io/mkwnj](https://osf.io/mkwnj) before any download ([docs/OWN_RECORD_CONFIRMATION.md](docs/OWN_RECORD_CONFIRMATION.md)); frozen model;
four studies run by the Jaeb Center, from MetaboNet 1.3: 1,386 people, 28,426 lows. Result: `results/stage3.json`, script `scripts/stage3.py`.

| | Loop | IOBP2 | FLAIR | DCLP5 | Pooled (95% CI) | Verdict |
|---|---|---|---|---|---|---|
| Observed/expected, two numbers | 0.89 | 0.86 | 0.86 | 0.78 | | |
| Observed/expected, plus own record | 0.99 | 0.95 | 0.93 | 0.94 | 0.96 (0.91–1.00) | confirmed |
| People whose risk was within half to double, two numbers → own record | 80% → 97% | 86% → 97% | 84% → 97% | 79% → 97% | spread −0.19 (−0.25 to −0.13) | confirmed |
| Lows caught at the false alerts of an 80 mg/dL alarm, change in points | +0.8 | −0.3 | −0.8 | +1.7 | +0.3 (−1.3 to 1.8) | no important loss: confirmed |

All three were also confirmed with the model learned only from 64 people outside the Jaeb Center, with 1 mg/dL added to Loop, and without Loop. What it does not show: the own record makes the risk figure right for more people, it does **not** catch
more lows; the two-number risk was already within 0.80–1.25 in three of these four studies; in children (DCLP5) high risks are still too high and low ones too low (calibration slope 0.70); all four are US studies, mostly on closed loop; no patient benefit was tested.
In the app (`own` in `app/warn.js`): only the risk figure on the patient page, only with 7 days and 288 earlier points, at most the last 42 days. Alerts do not use it, so a quiet past never removes a warning. The app gives the study code's figure to within 0.000002 (212 people from DCLP5 and FLAIR).

**Review checks (exploratory, after the registered result; [docs/REVIEW_CHECKS.md](docs/REVIEW_CHECKS.md)).** The two-number model catches only 1 to 3 points more lows than a simple alert that extends the last
change by 20 minutes and warns below 70 mg/dL: +3.2 (2.2–4.1) in 11 cohorts, +1.5 (−2.5 to 5.5) in Stage 2, +1.0 (−1.2 to 3.3) in Stage 3. With the own record, 73% of people have a figure within 0.80–1.25
(40% with two numbers), and risks of 60% or more are still too high (44–59% happen). A formula without fitting does as well. Results: `results/review.json`, `results/review-earlier.json`, script `scripts/review.py`.

**Benchmark on all 19 type 1 cohorts (exploratory, 26 December 2026; [docs/BENCHMARK_PLAN.md](docs/BENCHMARK_PLAN.md), `scripts/benchmark.py`).** Ten warning methods on the same decision points, at the false alerts of the 80 mg/dL alarm.
A simple line (last 15-minute change continued, look-ahead of 10 minutes chosen on the training cohorts) equals the two-number model: +0.2 points (0.0 to 0.3). So the two-number model has no useful advantage over a well-set simple alert.
Models that read 4 h of 5-minute readings are better: larger network +4.2 points over the line in all 19 (2.9 to 5.5), +6.1 in the eight later cohorts (4.5 to 7.7). The own-record risk has the best observed/expected for its size (95% prediction interval 0.87 to 1.08, against 0.60 to 1.31 for two numbers).
Larger network x own record, a formula without fitting, was best on both: +7.0 points over the line in the eight later cohorts (5.0 to 9.0), 78% of people within 0.80 to 1.25 (39% with two numbers). This combination was chosen after the scores were seen; its registered test (Stage 4, below) did not confirm it.
Integrity: no recording appears in two cohorts; 14 pairs of identifiers inside five cohorts share readings (results without the repeats: `results/benchmark-once.json`, same conclusions); scored on shuffled outcomes the model has an AUROC of 0.50 (0.49–0.52). 200 models trained on shuffled outcomes average 0.51 but range from 0.05 to 0.95: a random fit on two inputs still sorts points by glucose, in one direction or the other, so that check says little.

**Registered test (Stage 4), run once on 27 December 2026: not confirmed.** Plan public at [osf.io/tbpy7](https://osf.io/tbpy7) before any download ([docs/STAGE4_PLAN.md](docs/STAGE4_PLAN.md)). Frozen model: larger network x own record.
Four open sets not opened before: CTR3 (30 people), OhioT1DM (12), SIESTA (5), PhysioCGM (10); 57 people, 1,358 lows, no one left out. "Confirmed" needed all three tests. Result: `results/stage4.json`, script `scripts/stage4.py`. The file keeps 4 decimals; `results/stage4-digits.json` has the same results unrounded (the gain is 3.346 points, printed as 3.4 before 28 December 2026 by rounding twice). `node scripts/paper-check.js` recomputes every main number of the paper: [docs/PAPER_NUMBERS.md](docs/PAPER_NUMBERS.md). `scripts/who.py` describes the people of each cohort (age, sex, ethnic group, insulin delivery, glucose) as totals only: `results/who.json`.

| Test | Needed | Result (95% CI) | Verdict |
|---|---|---|---|
| Lows caught, model minus simple line with 10-minute look-ahead, at the false alerts of the 80 mg/dL alarm | at least 5 points | +3.3 (1.9 to 4.7) | not passed |
| Observed/expected | whole interval within 0.80–1.25 | 0.97 (0.94 to 1.00) | passed |
| Spread between people, model minus two numbers | below 0 | −0.17 (−0.25 to −0.08) | passed |

The gain in warnings is real but smaller than the 5 points set in advance, and about half of what the benchmark suggested. No set changed a verdict when left out. The own record did not clearly add lows to the network alone (+0.6, −0.5 to 1.4); it improved the risk figure (84% of people within 0.80–1.25, against 54% with two numbers).
The two-number model again equalled the line (0.0, −0.4 to 0.7). In SIESTA alone (33 lows) the model caught fewer lows than the line (−10.4, −15.7 to 6.7). By the plan, no overall claim is made and the app does not change. The simulated chance of passing, 84%, was too optimistic, as the plan warned.
Nine of the ten PhysioCGM people had 76 to 90 days of readings, not up to 17 as the plan's table said; the registered limit of 42 days per person applied.

Data: PhysioCGM ([doi:10.6084/m9.figshare.28136294](https://doi.org/10.6084/m9.figshare.28136294)), CC0. MetaboNet 1.3 ([doi:10.1177/19322968261441637](https://doi.org/10.1177/19322968261441637)), non-commercial research use only. The source of the data is the Jaeb Center for Health Research; the analyses, content and conclusions are the authors' own and were not reviewed or approved by the Jaeb Center or the study groups.

**Stage 5: does the network warn earlier in new people?** Registered at [osf.io/ksf3q](https://osf.io/ksf3q) before the data were opened, run once on 30 December 2026: **confirmed, narrowly**. OU-DATASET (Obuda University, Hungary, CC BY 4.0): 21 people on injections, 367 lows. At equal false alerts the larger network with the own record flagged 43% of lows at least 30 minutes ahead, the trend alert tuned for early notice 37%: 6.0 points more (95% CI 0.4 to 12.9; at least 5 and an interval above 0 were needed). That is about half the 12.5 points seen before. The network without the own record gained 2.4 (−3.2 to 8.8), the two-number model −2.2 (−5.7 to 2.0). Afterwards (exploratory, `results/stage5-checks.json`): with 20 other random seeds the interval stayed above 0; with any one person left out, 10 of 21 versions would still have passed. So the direction held in new people, but the size is uncertain. The app does not use it. Plan [docs/STAGE5_PLAN.md](docs/STAGE5_PLAN.md), script `scripts/stage5.py`, result `results/stage5.json`.

## Clinic brief: which patterns are real enough to raise
Lows and highs in each 6-hour part of the day, each with a status. **Confirmed**: ≥3 days and ≥90% probability of happening on
≥1 day in 5. **Review**: seen, not established. **Insufficient**: <5 assessable days, never reported as "no pattern". Below 14 days or 70%
wear nothing is Confirmed. Each pattern has a question for the visit and an agree/disagree decision; the page prints.

Status set from the first half of each Shanghai recording, checked in the second half (125 records, 109 patients, patient-cluster bootstrap CI):

| First-half status | Lows came back | Highs came back |
|---|---|---|
| Confirmed | 55% (32–76) | 79% (67–88) |
| Review | 35% (23–47) | 36% (24–49) |
| Not seen | 8% (4–13) | 4% (1–9) |
| Insufficient | 25% (15–35) | 49% (38–59) |

Rules were fixed before this test. Halves are about a week, so the 14-day requirement itself is untested; the thresholds are design choices, not consensus values.
Reproduce: `node scripts/patterns.js data/shanghai --out results/patterns.json`

Tested again with the full 14-day rule in 1,314 people with type 1 diabetes (`results/patterns-t1d.json`): Confirmed low patterns came back in the
next 14 days in 78% (95% CI 76–80), Review 43%, Not seen 15%; highs 95%, 66%, 25%.

## Evidence curator (method from OpenCurateGPT)
Question → Europe PMC (trials, meta-analyses) → one exact sentence per paper → named gates → `ExplicitOnly` / `RequiresReview` / `Insufficient`
→ one vote per registered trial → human accept/reject → CSV/JSON with SHA-256 of every source abstract. Deterministic by default. A language model
may only nominate a sentence; the same gates decide. Only the question leaves the machine.

Blind checks of accepted sentences (direction correct):

| Round | Questions | Correct | Then |
|---|---|---|---|
| 1 | 6 | 8/14 (57%) | used to improve the rules |
| 2 | 6 new | 13/20 (65%) | used to improve the rules |
| **3 (final, rules frozen)** | 10 new | **37/45 (82%, 95% CI 69–91%)**, 1 reversed | reported as is |

Labels come from one AI reader, blind to predictions: not independent clinicians, and round 3 measures precision only (recall was 37–44% in rounds 1–2,
because the gates prefer to hold). So the confirmed verdict counts human-accepted rows only. `node scripts/evidence.js --raters` writes a blinded sheet for two clinicians.
Verdicts are vote counts by direction: no effect size, no risk of bias, first 25 trials and 25 meta-analyses only.

```bash
node scripts/evidence.js --intervention aid --outcome tir --population t1d --out results/ev-aid   # live search
node scripts/evidence.js --bench      # re-score the benchmark
node scripts/evidence.js --library    # rebuild the offline snapshot in the app
```


## Research miner (effect sizes from research databases)
`app/mining.js` reads every matching randomised trial in Europe PMC (PubMed records), plus preprints and ClinicalTrials.gov, and shows:
- each between-group effect with its 95% CI, the exact sentence, and arithmetic checks (estimate inside its interval, P value agrees, plausible size, unit and direction stated);
- a random-effects summary (REML, Hartung-Knapp, prediction interval, leave-one-out) **of the trials a person has confirmed**, at least 3, one per registered trial;
- finished trials with no result found, newest preprints (never counted), rising topics, and a map of missing trials.

No language model, no key, no patient data sent. **Accuracy** (`results/mining-benchmark.json`, labels by one AI reader, not clinicians): in the last three blind rounds all 56 results
were copied correctly, but only 13/24, 14/20 and finally 7/12 (58%, 95% CI 32–81%) answered the question asked. One reversed direction was found by audit and fixed. So nothing is combined until confirmed.
Pooling reproduces metafor on the BCG vaccine trials; 7 unconfirmed closed-loop trials give +12.5 points of time in range (7.8–17.2) against 11.4–11.7 in published meta-analyses.
Limits: abstracts only; no risk-of-bias assessment; a trial paper that uses neither the registry number, acronym nor title looks unpublished.

```
node scripts/mine.js --intervention aid --outcome tir --population t1d --out results/mine-aid   # live
node scripts/mine.js --bench      # re-score the benchmark
node scripts/mine.js --library    # rebuild the offline snapshot in the app
```

## External validation: Shanghai T1DM/T2DM (open data)
[Zhao et al., Sci Data 2023](https://doi.org/10.1038/s41597-023-01940-7), [figshare](https://doi.org/10.6084/m9.figshare.20444397), CC BY 4.0.
125 records / 112 patients (FreeStyle Libre, 15-min); 3 records excluded (< 300 windows) → **122 records, 109 patients**
(16 T1D records from 12 patients, 106 T2D). Every arm is scored on the same calibration (60–80%) and test (last 20%)
windows of each record. Population arms: 5-fold cross-validation **grouped by patient** (no patient's other records
in their own training pool). CIs: patient-cluster bootstrap. Full output: `results/shanghai.json`.

| Model | RMSE 30 min (95% CI) | RMSE 60 min | Coverage 30 min (target 90%) | Sens / PPV for lows, 30 min | Forecast change on retraining (MAPE) | Alert flips (CII) |
|---|---|---|---|---|---|---|
| No change | 15.8 | 26.2 | – | – | – | – |
| Ridge, per patient | 12.6 (12.0–13.2) | 23.0 | 89.6% | 96% / 11% | 1.38 mg/dL | 1.2% |
| Neural net, per patient | 13.4 (12.7–14.0) | 23.5 | 89.9% | 93% / 9% | 4.72 mg/dL | 4.1% |
| Ensemble | 12.7 (12.1–13.2) | 22.7 | 89.7% | 95% / 11% | – | – |
| Ridge, pooled with other patients | 12.6 (12.0–13.2) | 23.1 | 90.1% | 96% / 8% | – | – |
| Neural net, population only | 12.2 (11.6–12.8) | 22.1 | 90.3% | 95% / 9% | – | – |
| **Neural net, population + fine-tuned** | **11.9 (11.3–12.5)** | **21.4** | 89.9% | 96% / 10% | 2.45 mg/dL | 1.9% |

Findings:
1. All arms beat no-change (per-patient Wilcoxon p < 1e-10 at 30 min). Fine-tuned population network beats per-patient
   ridge at both horizons (p < 1e-10): −5.6% RMSE at 30 min, −7.0% at 60 min.
2. A network trained on one patient's 3–14 days is *worse* than ridge and 3.4× less stable: too little data per patient
   (ML needs 5–10× the sample size of regression; pmsims). Population pretraining fixes both: best accuracy, instability halved.
3. Conformal coverage held at 88.9–91.7% in every subgroup (T1D/T2D, sex, age < / ≥ 65, HbA1c < / ≥ 8%);
   sensitivity 94–100% across subgroups (equalised odds).
4. **Alert rule.** The interval-edge rule over-fires (PPV ~10%, 8.9 alerts / 24 h; net benefit negative above pt 0.05).
   Replaced by default with a **calibrated risk of a low** (conformal predictive distribution from signed calibration errors
   in the same glucose band) and **alert when risk ≥ pt**. pt is the clinician's trade-off (1 caught low is worth
   1/pt − 1 false alerts), not a parameter tuned on outcomes; decision theory says this rule maximises net benefit at pt
   when risks are calibrated. Ridge, 30 min:

   | Rule | Sens | PPV | Alerts / 24 h | Net benefit ‰ at pt 0.1 |
   |---|---|---|---|---|
   | Interval edge | 96% | 11% | 8.9 | 0.8 |
   | Risk ≥ 5% | 91% | 14% | 6.3 | – |
   | **Risk ≥ 10% (app default)** | 83% | 22% | 3.9 | **5.1** |
   | Risk ≥ 20% | 69% | 30% | 2.3 | – |
   | Alert everyone | 100% | 1% | – | −99.6 |

   Risk rule net benefit is positive at every pt from 0.02 to 0.3 (30 min, both arms); gain over the interval rule at
   pt 0.1: +4.3‰ (95% patient-cluster CI 2.8–5.9), +9.7‰ at 60 min. Alert decisions flip less on retraining (CII 0.8%
   vs 1.2%). AUROC of the risk 0.97 (30 min), 0.92 (60 min). Low counts are window-level, correlated within patient.
5. **Risk calibration.** Raw risks over-predict ~2× (2.05% vs 1.04% observed; intercept −0.65, slope 1.17), erring toward
   more alerts. Logistic recalibration learned on other patients (patient-grouped 5-fold, never on the scored patients)
   fixes it (1.03% vs 1.04%, slope 0.99) and rescues 60-min net benefit for the fine-tuned net (−0.8 → +4.3‰ at pt 0.1);
   coefficients are stable across folds but cohort-specific (one sensor, inpatients), so the app does not apply them.
   Per-patient online recalibration is the next step.
6. Leakage audit: features are CGM-only (insulin, meals, CBG and ketones excluded: recorded around events); no ID
   features; patient-grouped folds; tripwire (AP or sens & spec > 0.99) flagged 0 of 1,464 fits.

Caveats: single centre, Chinese adults, mostly T2D and inpatient-length recordings (3–14 days), one sensor type.
Retrospective; not evidence of clinical benefit.

### OhioT1DM validation
BGLP protocol: per patient, fit on `<id>-ws-training.xml` (last 20% of it calibrates the interval), score on
`<id>-ws-testing.xml`. Reports RMSE/MAE at 30 and 60 min, the no-change baseline, interval coverage and
sensitivity for lows. Reference to beat: RMSE 18.64 @30 min, 31.07 @60 min (Zhu et al., evidential RNN).
The data needs a data use agreement: http://smarthealth.cs.ohio.edu/OhioT1DM-dataset.html
CSV: a time column and a glucose column (mg/dL or mmol/L, auto-detected); 5- or 15-minute readings (interval detected).

## Claude Code setup
- `CLAUDE.md` — project rules and clinical guardrails.
- `.mcp.json` (not in the repository: it holds paths of one computer; copy `.mcp.example.json`) — BioMCP, PubMed, NotebookLM (notebook alias `diabetes-ai`).
- `.claude/skills/` — `cgm-metrics`, `evidence-scan`, `clinical-safety-review`.
- `plugins/glucosentinel/` — shareable plugin: the three skills, agent `clinical-evidence-reviewer`,
  commands `/validate-model`, `/evidence`. Install: `/plugin marketplace add ./` then `/plugin install glucosentinel@limho`.
- From Anthropic's `anthropics/skills` (commit 719bc4d, Apache 2.0, unmodified): `frontend-design` and `webapp-testing`. The second needs `pip install playwright`.
- `anthropics/healthcare` and `anthropics/life-sciences` are registered as plugin sources but nothing from them is switched on. To add one: `/plugin install healthcare@healthcare` (FHIR, coding, trial protocols; it also connects outside servers, so read its page first).

## Synthetic benchmark (seed 11, 28 days, 30-min horizon, 90% interval)
| Model | MAE | RMSE | Coverage | Adaptive coverage |
|---|---|---|---|---|
| No change | 15.8 | – | – | – |
| Ridge | 10.9 | 19.1 | 90.8% | 90.2% |
| Neural network | 10.6 | 17.0 | 88.9% | 90.0% |
| Ensemble | 10.1 | 17.4 | 90.6% | 90.0% |

Synthetic data only: it shows the pipeline works, not clinical performance. Lows are rare, so sensitivity rests on
few events. Real data: the main study and the Shanghai validation above. See `docs/EVIDENCE.md`.

## Gaps in the field and what this repo does about them
Gaps from `artificial-intelligence-in-diabetes_f8662e.pdf` and 2025–26 literature (sources in `docs/EVIDENCE.md`).
| Gap | What GlucoSentinel does | Still open |
|---|---|---|
| Prediction models rarely validated externally or prospectively | 11 type 1 cohorts, each predicted by models trained on the others (1,702 people); Shanghai T1DM/T2DM (122 records); registered confirmation in four new cohorts (90 people); no-change baseline always shown | Risks were too high in the four confirmation cohorts; a prospective study; OhioT1DM (DUA) |
| Black-box deep learning, low clinician trust | Ridge baseline next to the network; occlusion attributions; physiological rate cap | Clinician usability study |
| Point forecasts with no uncertainty | Split-conformal intervals, coverage reported | — |
| Average coverage hides failure in the hypo range (equity across glucose levels) | Per-band (Mondrian) calibration; coverage by band and night/day | Demographic subgroups need real cohorts |
| Performance drift after deployment | Adaptive conformal inference; rolling 24-h coverage monitor with drift flag | Prospective monitoring |
| One-size-fits-all models | Per-patient training; population pre-train + fine-tune | Cold-start with < 2 days data |
| Privacy | All computation in the browser; LLMs get a 30-number aggregate only | Federated training across sites |
| LLM hallucination and unsafe advice | Number-level grounding check, treatment-advice flags, no-LLM rule-based comparator | Blinded clinician rating (Study B) |
| CGM under-used vs retinal imaging | Whole app is CGM-first | Multimodal (CGM + retina) |

## Roadmap — ranked by lives-saved potential × feasibility
| # | Idea | Why it matters | Status |
|---|---|---|---|
| 1 | Validate on OhioT1DM / T1DEXI, nocturnal subset | Night lows are the deadliest and least noticed | harness ready, awaiting data |
| 2 | Adaptive conformal (drift-robust coverage) | Sensors, illness, exercise shift the distribution | done (synthetic) |
| 3 | GluFormer-style self-supervised CGM encoder as features | Foundation models transfer across devices/countries | research |
| 4 | Federated per-clinic training | Equity: reach under-served sites without moving data | research |
| 5 | LLM narrative of the AGP, grounded in computed metrics only | Clinician time; metrics stay deterministic | built; rating study planned |
| 6 | Retina + CGM multimodal complication risk | Retina is a systemic biomarker (CKD, CVD) | idea |

## How to cite
Alam, M. N. (2026). *GlucoSentinel* (version 1.1.0) [computer software]. Zenodo. https://doi.org/10.5281/zenodo.25782554

## Data and licences
- No patient data is in this repository. Raw recordings stay in `data/`, which git ignores. `results/` holds aggregate results, model scores per record of the public Shanghai dataset (its public record number, no personal details), and trained models.
- DiaData version 3, CC BY-NC 4.0, doi:10.5281/zenodo.17285631. The frozen models were trained on it, so treat them as non-commercial too.
- ShanghaiT1DM/T2DM, CC BY 4.0, doi:10.6084/m9.figshare.20444397.
- OhioT1DM needs a data use agreement and is never committed.
- The code is under the MIT licence (`LICENSE`). MIT does not cover what was fitted on non-commercial data: the trained models (`results/frozen-*`) and their numbers in the app (`app/warn.js`) are for non-commercial use, as the data terms ask.
- `.claude/skills/frontend-design` and `webapp-testing` are Anthropic's, under Apache 2.0 (`LICENSE.txt` in each).
