# Analysis plan: do low-glucose warnings transport to a new clinic, and what repairs them?

Written 23 December 2026, before any glucose value in DiaData was opened. The SHA-256 of this file is stored in the
results file. Any later change is listed under "Deviations" with its reason; the text above that heading is not edited.

## What was already known when this was written
- Shanghai T1DM/T2DM results from this project (results/shanghai.json). That cohort is therefore not unseen.
- DiaData enrolment tables (cohort, age, sex, race). No glucose data.
- A preprint (doi:10.21203/rs.3.rs-12184264/v1): alert thresholds set in DCLP3 exceeded their false-alert budget in DCLP5 and PEDAP.
- A systematic review (doi:10.2196/100653): of glucose-prediction studies, 4.0% had external validation, 4.8% calibration, 2.6% net benefit.

## Questions
1. **Transport.** If a warning model is trained in other cohorts and moved unchanged to a new one, are its risks still correct?
2. **Value.** At the same number of false alerts, does machine learning catch more lows than a rule a clinician could write down?
3. **Repair.** How many local patients and days of CGM make the risks correct again?

## Data
- **Stage 1 (this plan).** DiaData v3, raw 5-min table (doi:10.5281/zenodo.17285631, CC BY-NC 4.0). The preprocessed table is not used:
  its gap filling looks into the future. Cohort = source study. Extra test-only cohort: Shanghai T2DM (CC BY 4.0), to test type 1 → type 2.
- **Stage 2 (confirmation, locked).** AZT1D, T1D-UOM, BrisT1D and the Meal Time Observational Study. Not to be opened until this plan is
  registered publicly. The frozen Stage 1 models and rules are then run once.

## Preparation
- 5-min bins; each reading goes to one 15-min slot (centre bin, else the earlier neighbour, else the later). No filling of gaps.
  Readings outside 39–401 mg/dL are dropped. First 42 calendar days with data per patient.
- **Decision point**: a slot with glucose ≥70 mg/dL, all 8 earlier slots (2 h) and both next slots (15 and 30 min) present.
- **Outcome**: glucose <70 mg/dL at either of the next two slots.
- Patients need ≥288 decision points (3 days). A cohort enters the pooled analysis with ≥10 such patients and ≥50 low events.
- **Low event**: ≥2 consecutive slots <70 mg/dL (consensus 15 min), with decision points 15 and 30 min before onset. Caught = an alert
  15–60 min before onset. **False alert**: alerts ≤30 min apart form one episode; false if no reading <70 from its start to 60 min after its last alert.
  Burden = false episodes per 96 decision points (24 h).

## Methods compared (all on identical decision points; CGM only, no patient ID, insulin or meal data)
| Name | What it is |
|---|---|
| threshold | glucose now below a cut-off; standard setting 80 mg/dL |
| slope | straight line through the last three slots, extended 30 min; standard setting <70 mg/dL |
| logistic | logistic regression on the 9 slots, log(now), 2-h minimum, last absolute change (primary model) |
| boosting | histogram gradient boosting, 200 trees, 31 leaves, learning rate 0.1, ≥200 per leaf, L2 1 |
| GRU | recurrent network, 1 layer, 64 units, on the 9 slots; Adam 1e-3, batch 2,048, up to 15 epochs, stopped on 10% of training patients |

No tuning. **Leave-one-cohort-out**: train on all other cohorts (300 random decision points per patient, no class balancing), test on every patient of
the left-out cohort. Seeds fixed.

## Primary outcomes
1. **Transport:** observed/expected lows (O/E) of the logistic model per cohort; random-effects pooled value and 95% prediction interval (the
   range expected in the next clinic). *Transports* if that interval lies within 0.80–1.25; otherwise it does not.
2. **Value:** share of low events caught, at the false-alert burden of the 80 mg/dL threshold in the same cohort: each learned model minus the better of
   threshold and slope (better by pooled value). *Clinically meaningful* if ≥5 percentage points with a CI above 0.
3. **Repair:** the smallest local sample (5, 10, 20, 40 patients × 3, 7, 14 days) after which logistic recalibration (intercept only; intercept
   and slope) puts O/E within 0.80–1.25 in ≥90% of 200 random draws. Tested on days 15–42 of the other local patients. Cohorts with
   ≥60 patients with ≥21 days.

## Secondary outcomes
AUROC, calibration slope, Brier score; net benefit at risk thresholds 0.05, 0.10, 0.20 against both rules, alert-all and alert-none; alerts at
risk ≥0.10: caught, false per 24 h, lead time; the same by age band, sex and race/ethnicity (groups with ≥20 patients); O/E against each
cohort's low rate, age and period (exploratory).

## Statistics
Within cohort: 500 patient-cluster bootstrap samples. Across cohorts: REML with Hartung–Knapp intervals and a 95% prediction interval, on log
(O/E) and logit (AUROC) scales, raw scale for differences. Estimates and intervals, no significance claims for secondary outcomes.
Reporting: TRIPOD+AI and TRIPOD-Cluster. Any AUROC > 0.99 triggers a leakage audit before it is reported.

## Deviations
Added 23 December 2026, still before any glucose value was opened:
- The stored hash covers the text above this heading, so that this list can grow.
- Shanghai T1DM is not used to train the model tested on Shanghai T2DM (same hospital study).
- **Second study, clinic-brief patterns.** Rule and outcome unchanged from results/patterns.json (tier from the first 14 days; "came back" =
  present on ≥20% of assessable days in the next 14). Patients: first 28 consecutive calendar days with ≥70% of readings in each half.
  Main result: share of Confirmed low patterns that come back, against "any low seen" and "Not seen". Reported pooled and per cohort.

Added after the planned results were seen (exploratory; script step `explore`, file results/transport-extra.json):
- Two-number model (glucose now, change over the last 15 min), the one-line rule "now minus the last 15-min fall is below 70", and a
  9 × 5 risk grid.
- Lows caught with ≥30 min notice, lows that reached <54, lows between 00:00 and 06:00, O/E by week, share of lows that could be judged.
- Repair in the two cohorts that needed it most (Shanghai T2DM, SHD), whose records were too short for the planned test.

Robustness checks, written down before they were run but after the planned and follow-up results were seen (exploratory; script
`scripts/robust.py`, file results/robustness.json). Every result is reported, whichever way it falls. Gains are paired within patients,
at the false-alert burden of the comparator, pooled over the same 11 cohorts:
- **Comparator.** Alarms at 75, 80, 85, 90 and 100 mg/dL, and straight-line alarms 15 and 30 min ahead, instead of the 80 mg/dL alarm only.
- **Visible sensors.** Gain in SHD, where sensors were blinded, next to the pooled gain of the other ten.
- **Finer data, larger network.** Two-layer GRU, 128 units, 4 h of 5-minute readings with a missing-reading flag, up to 2,000 checks per
  patient (planned network: one layer, 64 units, 2 h of 15-min readings, 300 checks). One seed, no tuning. Compared with the two-number model.
  Same outcome and decision points.
- **People in more than one trial.** Train on the five type 1 cohorts from outside the Jaeb Center only, test on the eight Jaeb cohorts; and the reverse.
- **Outside the United States.** DDATSHR, HUPA-UCM and Shanghai T1DM each and together.

Added after the larger network was seen to beat the two-number model (+3.1 points, 1.3 to 5.0), before this check was run:
- **Is it the network or the finer readings?** The two-number logistic model plus the changes over the last 5 and 10 minutes (four readings, 5 min
  apart; a missing one is carried forward), same training sample as the two-number model. Compared with the two-number model and the larger network.
- The larger network was then trained on all 13 type 1 cohorts with the same recipe and frozen for Stage 2 (results/frozen-larger-gru.npz).

Added on 24 December 2026, after all results above were seen:
- **Out-of-range readings.** The plan drops readings outside 39–401 mg/dL, which removes the deepest lows of sensors that report below 39. Only RT-CGM
  has a meaningful number (1.9% of its readings below 70). It was scored again with those readings set to 39 or 401 (`scripts/clip.py`, file results/clip.json).
  The planned results stand as they are.
