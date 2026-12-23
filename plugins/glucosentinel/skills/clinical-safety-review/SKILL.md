---
name: clinical-safety-review
description: Safety and validity checklist for any change to a clinical model, threshold, alert rule or patient-facing text in GlucoSentinel. Use before merging such a change, or when asked whether a model is ready, safe or valid.
---

# Clinical safety review

Run `node --test` and `node scripts/evaluate.js` (synthetic) plus any real held-out CSV available. Then check each item; report pass/fail with the evidence.

## Validity
- [ ] Chronological split only (train → calibrate → test). No shuffling, no feature from the future, no test data in fitting or calibration (leakage).
- [ ] Persistence (no-change) baseline reported; model beats it on held-out MAE.
- [ ] Interval coverage within ±5 points of nominal on held-out data.
- [ ] Sensitivity for lows reported with counts (tp/fn). Few events → say the estimate is unstable.
- [ ] Regular-sampling and minimum-data guards still refuse bad input.
- [ ] Leakage audit: CGM-only features, no ID feature, population folds grouped by patient; no AP or sens&spec > 0.99 unexplained.
- [ ] Prediction stability reported (MAPE, CII from `stability()`); a network must not be less stable than ridge without saying so.
- [ ] CIs by patient-cluster bootstrap; net benefit reported beside sensitivity (alarm burden).

## Safety
- [ ] No dosing, carbohydrate or treatment instruction anywhere in output or UI.
- [ ] Alerts state uncertainty and tell the user to confirm with CGM / fingerstick.
- [ ] "Research prototype, not a medical device" visible.
- [ ] Thresholds trace to a consensus source in docs/EVIDENCE.md.
- [ ] Failure mode is silent-safe: missing data → "forecast unavailable", never a stale number.
- [ ] Evidence rows quote the source exactly; rule changes had a new blind round; the confirmed verdict uses human-accepted rows only.
- [ ] Clinic brief: missing data shown as Insufficient, questions only.

## Equity and generalisation
- [ ] Note which populations the evidence covers (age, T1D/T2D, pregnancy, device).
- [ ] Pregnancy, paediatrics and older/high-risk adults use their own targets, not adult defaults.

## Reporting
Map to TRIPOD+AI (development/validation) and DECIDE-AI (early clinical evaluation) when writing up.
- Research miner: only human-confirmed rows are pooled; audit the sign of every accepted effect; `node scripts/mine.js --bench` re-scored after any rule change.
