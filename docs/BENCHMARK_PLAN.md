# Benchmark on all 19 open type 1 cohorts (exploratory)

Written on 26 December 2026, before `scripts/benchmark.py` was run. The registered results and the review checks were already known, so everything here is exploratory.
No frozen model is refitted, no registered test is run again and no verdict changes. New opponents are trained on Stage 1 cohorts only. All results are reported whichever way they fall.

## Why
Each stage compared a different set of methods, mostly against an 80 mg/dL alarm. A fair benchmark needs the same methods, decision points and measures everywhere, and the strongest simple opponent we can build.

## Data
Stage 1: 11 pooled cohorts, each predicted by models trained on the others. Stage 2: AZT1D, T1D-UOM, BrisT1D, MealTime. Stage 3: Loop, IOBP2, FLAIR, DCLP5. In Stages 2 and 3 every model was trained on Stage 1 only.
Decision points, lows and false alerts as in docs/ANALYSIS_PLAN.md.

## Methods
1. `now`: glucose now.
2. `line20`: the last 15-minute change continued for 20 minutes.
3. `lineTuned`: the same line with the look-ahead (0, 10, 15, 20, 30, 45 or 60 min) that catches most lows in the training cohorts at the false alerts of the 80 mg/dL alarm. For risks, a logistic regression on that one value.
4. `two`: the two-number model.
5. `logistic`, `boosting`, `gru`: the planned models (2 h of 15-minute readings).
6. `boost5` (new): gradient boosting on 4 h of 5-minute readings, their changes and spread, up to 2,000 points per person.
7. `big`: the larger network (4 h of 5-minute readings).
8. `transformer` (new): mean of three seeds, same input as 7. Stages 2 and 3 only.
9. `own`: the own-record risk, from day 8 only, on the same points as the others there.

## Measures
Lows caught at the false alerts of the 80 mg/dL alarm (main), and at 1, 2 and 3 false alerts per 24 h; AUROC; average precision; Brier skill (against always giving the cohort's own low rate); observed/expected; calibration slope.
People are resampled, never points. Pooling: REML with Hartung-Knapp and resampled people; a statement needs both.

## Questions, with rules fixed now
1. Does the two-number model beat the tuned line? 2. Does any learned model beat the tuned line? 3. Which method gives the best risk figures from day 8?
For 1 and 2, in all cohorts together: "useful" = at least 5 points and both intervals above 0; "no useful advantage" = both upper limits below 5 points; otherwise "unclear".

## Integrity checks
- Copied recordings: any run of 24 consecutive 5-minute readings (at least 8 different values) found in two people, within or across cohorts. This finds copied data, not one person measured in two periods.
- Shuffled outcomes: a model trained on shuffled outcomes must give an AUROC near 0.5.
- AUROC and average precision recalculated with scikit-learn in one cohort.

**Added after the copied-recordings check and the tuning of the line in Stage 1 were seen, before any benchmark score was calculated**

- The check found the same readings under two identifiers inside some cohorts, none across cohorts. The benchmark is also scored without the repeats.
- The same check on 16 consecutive 15-minute readings, because some sensors store only those.

**Added after the benchmark scores were seen**

- The shuffled-outcome check was badly designed: one model fitted to shuffled outcomes still ranks by glucose in some direction, so its AUROC can lie anywhere. Replaced by 200 shuffles (their mean should be near 0.5) and by the real model against shuffled test outcomes.
- `ownBig` and `ownBoost5`: the larger network and `boost5` with the existing formula without fitting, risk x (lows seen + 10) / (lows expected + 10), from day 8. Chosen because the network ranked best and the own record had the best observed/expected. This idea came from these results, so it needs new data before any claim.
