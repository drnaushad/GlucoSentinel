# Confirmation plan (Stage 2)

Status: **locked, not run.** No one on this project has opened the glucose data of the cohorts below. Register this file publicly
(for example on OSF) before running it. After that it is run once, and the result is reported whatever it shows.

## Why
The two-number model and the one-line rule were found after looking at Stage 1. A finding made that way needs fresh data.

## Data
| Cohort | Source | Licence |
|---|---|---|
| AZT1D (25 adults, automated insulin delivery) | doi:10.17632/gk9m674wcx.1 | CC BY 4.0 |
| T1D-UOM (UK adults) | doi:10.5281/zenodo.17361905 (version 1.0.4, the newest on 23 December 2026) | CC BY 4.0 |
| BrisT1D open release (UK young adults) | BrisT1D-Open, doi:10.5523/bris.33z5jc8fa6tob21ptrugzqog08 | CC BY 4.0 |
| Meal Time Observational Study | zenodo.org/records/23327312 | CC BY 4.0 |

Preparation, decision points, events and false alerts exactly as in docs/ANALYSIS_PLAN.md. Models exactly as in results/frozen-models.json
and results/frozen-models-gru.npz; nothing is refitted. The larger network is results/frozen-larger-gru.npz (SHA-256 3649e27036ab749c98fa6c47dd8e161af4afb0c8377dc659619a3e7ea4d0dc80),
trained once on all 13 Stage 1 type 1 cohorts (1,710 people). It reads 4 h of 5-minute readings, prepared as in scripts/robust.py (`prep`, `seq`);
missing 5-minute readings are carried forward and flagged. No cohort is left out because its sensors record less often: the share of 5-minute
bins filled is reported for each.

## Tests
1. **One-line rule.** Alert when glucose now minus its fall over the last 15 min is below 70 mg/dL, against an alarm at 80 mg/dL.
   Confirmed if pooled lows caught are higher (95% CI above 0) **and** pooled false alerts per 24 h are not higher (point estimate ≤0 and upper
   95% limit ≤0.25).
2. **Two numbers against 80 mg/dL at equal false alerts.** Confirmed if the gain is ≥5 percentage points with a 95% CI above 0.
3. **Two numbers against deep learning at equal false alerts.** Two opponents, both at the false alerts of the 80 mg/dL alarm:
   (a) the planned network (GRU, 64 units, 2 h of 15-minute readings); (b) the larger network (two layers of 128 units, 4 h of 5-minute readings).
   For each, "no useful advantage" is confirmed if the upper 95% limit of (network − two-number) is below 5 percentage points. Both results
   are reported. "No useful advantage of deep learning" is claimed only if both are confirmed. If (b) fails, the claim is limited to the planned network.
4. **Are the risks right?** O/E per cohort with 95% CI, and how many of the four fall within 0.80–1.25. Descriptive.

Pooling: with four cohorts, random effects (REML, Hartung–Knapp) plus a pooled patient-level bootstrap stratified by cohort. If the two disagree
on a verdict, the verdict is "not confirmed".

## Secondary
- Lows reaching <54 mg/dL, lows at night, notice ≥30 min.
- Two numbers against alarms at 75, 85, 90 and 100 mg/dL, each at that alarm's own false alerts per 24 h, pooled as above. All four are reported
  with 95% CIs. Descriptive: they do not change the verdict of any test above.

## Changes before registration
23 December 2026, with the glucose data of all four cohorts still unopened: dataset version and DOI filled in for T1D-UOM and BrisT1D; the four extra
alarm settings added as a secondary comparison, because Stage 1 robustness checks (results/robustness.json) showed that the gain depends on the
alarm: about 22 points against 75 mg/dL, 16 against 80, 10 against 85, 5 against 90 and 2 against 100. Tests 1, 2 and 4 are unchanged.

Same day, same condition: the larger network was added to test 3 as a second opponent with the same 5-point limit. In Stage 1 it beat the
two-number model by 3.1 points (95% CI 1.3 to 5.0), so testing only the smaller network would have been too easy. This makes test 3 harder to pass.
