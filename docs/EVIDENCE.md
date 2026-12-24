# Evidence log

One line per source that drives a decision. Design · n · external validation. DOI links.
PubMed records retrieved 2026-12-23 via the PubMed MCP.

## Constants used in code
- Battelino 2019 — International Consensus on Time in Range: TIR/TBR/TAR/CV targets, 15-min event rule, 14-day/70% sufficiency (consensus statement). [doi](https://doi.org/10.2337/dci19-0028)
- Klonoff 2023 — Glycemia Risk Index: GRI = 3.0·VLow + 2.4·Low + 1.6·VHigh + 0.8·High, zones A–E (J Diabetes Sci Technol 2023;17:1226–1242, doi:10.1177/19322968221085273; checked in PubMed).
- Bergenstal 2018 — Glucose Management Indicator: GMI (%) = 3.31 + 0.02392 × mean mg/dL (Diabetes Care 2018).
- Benhalima 2026 — CGM/AID in pregnancy, international consensus; pregnancy targets differ from adult targets (consensus, 24 societies). [doi](https://doi.org/10.1016/S2213-8587(25)00335-3)

## Why this project: field map (artificial-intelligence-in-diabetes_f8662e.pdf, NotebookLM `diabetes-ai`)
- Retinopathy screening is mature (pivotal trials, CE/FDA devices); CGM forecasting is under-exploited relative to imaging.
- Open problems named: calibrated uncertainty, per-patient personalisation, interpretability, physiological fidelity (Calzavara 2026 review, 26 studies).
- Lutsker 2026 — GluFormer CGM foundation model, >10M readings, 19 external cohorts (Nature). [doi](https://doi.org/10.1038/s41586-025-09925-9)
- Zhu (Imperial) — evidential + meta-learning forecaster, RMSE 18.6 mg/dL @30 min, 31.1 @60 min (benchmark to beat).
- Healey 2025 — GPT-4 computed 9/10 AGP metrics correctly; supports deterministic code for metrics, LLM only for narrative.

## Forecasting / predictive alerts (2025–2026)
- Herrero 2026 — Predictive low-glucose alerts: −2.9 pp TBR, +3.6 pp TIR, −67% hypo alarms (in silico, 204 digital twins from REPLACE-BG; industry-funded). Supports value of 30-min low prediction; not clinical proof. [doi](https://doi.org/10.1177/15209156261432144)
- Liu 2026 — Nocturnal hypoglycaemia in elderly T2D, stacked ensemble AUROC 0.926 (retrospective, n=1,128 + 100 validation; single centre). [doi](https://doi.org/10.3389/fendo.2025.1685969)
- Sarani Rad 2026 — Digital twins in diabetes, 28 studies; validation mostly retrospective/simulation, human oversight rare (scoping review). [doi](https://doi.org/10.2196/83059)

## Methods added for the field's gaps
- Adaptive conformal inference: Gibbs & Candès, NeurIPS 2021, "Adaptive conformal inference under distribution shift" (arXiv:2106.00170). Update α_t ← α_t + γ(α − err_t), γ = 0.005, applied only once the outcome arrives (horizon later).
- Mondrian (group-conditional) conformal: Vovk et al., *Algorithmic Learning in a Random World* (2005). Groups = glucose bands <100, 100–180, >180.
- Physiological rate cap 5 mg/dL/min: conservative bound above reported maximal CGM rates of change (~3–4 mg/dL/min).
- Neural network vs linear vs ensemble on the same split; population pre-train + fine-tune (`ohio.js --pop`).

## Alert decision rule
- Vickers & Elkin 2006, decision curve analysis: net benefit = TP/N − FP/N · pt/(1−pt); the optimal policy with calibrated risks treats when risk ≥ pt. [doi](https://doi.org/10.1177/0272989X06295361)
- Vovk et al. 2017/2019, conformal predictive distributions: calibrated predictive CDFs from calibration residuals → `risk()` in `fit`.

## External validation data
- Zhao 2023 — ShanghaiT1DM (n=12) and ShanghaiT2DM (n=100) datasets: CGM 3–14 days, clinical characteristics, labs, medications, diet. [doi](https://doi.org/10.1038/s41597-023-01940-7) · data [doi](https://doi.org/10.6084/m9.figshare.20444397) (CC BY 4.0). Results: `results/shanghai.json`, README.
- Raza 2026 — CGM features classify T1D vs T2D across 8 cohorts including ShanghaiT1DM/T2DM; sensor substitution (Libre ↔ Dexcom) changed predictions, so pooled-manufacturer models need paired-sensor checks. Relevant to our single-sensor Shanghai result. [doi](https://doi.org/10.2196/113660)

## Validation methodology (NotebookLM `diabetes-ai` sources, Dec 2026)
- Prediction stability: stable AUROC does not imply stable individual predictions; report MAPE and CII over bootstrap refits; neural networks far less stable than regression at a given sample size (GUSTO-1, n=40,830). [arXiv:2609.19019](https://arxiv.org/pdf/2609.19019) → `stability()`.
- Data leakage: exclude post-outcome predictors and ID proxies; audit top features (Chiavegatto Filho, JMIR 2021). [link](https://www.jmir.org/2021/2/e10969/PDF) → CGM-only features, no ID.
- Target-leakage provenance audit: partition before fitting, majority-class baseline, AP for rare outcomes, audit any result > 0.99 (JIDMIS 2026). [link](https://www.jidmis.org/index.php/jidmis/article/download/4182/1862) → `avgPrecision`, `leakageFlag`.
- Separate train/test on unseen individuals; prefer cross-validation for generalisation error (BMJ rapid response). [link](https://www.bmj.com/content/368/bmj.m441/rr) → patient-grouped K-fold.
- Sample size: ML needs 5–10× the development data of regression; size for calibration slope ≥ 0.9 with assurance (pmsims). [arXiv:2602.23507](https://arxiv.org/pdf/2602.23507) → explains per-patient MLP underperformance; motivates population pretraining.
- Bias: report subgroup performance with use-aligned fairness metrics (equalised odds for alerts) (PLOS Digit Health). [link](https://journals.plos.org/digitalhealth/article/file?id=10.1371/journal.pdig.0000651&type=printable) → subgroup table.
- Clinical utility: calibration + decision curve analysis, ML vs logistic benchmark, TRIPOD-AI (asthma, JMIR Preprints). [link](https://preprints.jmir.org/preprint/115025) → `netBenefit`.
- Clinical XAI: ≥3 blinded expert reviewers with κ/ICC; stratified calibration; appropriate-reliance metrics. [doi](https://doi.org/10.1145/3816420) → Study B rater design.

## Clinic brief and evidence curator
- Pattern status thresholds (≥3 days, P(day-rate ≥ 20%) ≥ 0.9 with a Jeffreys prior, ≥5 assessable days, ≥2 h above 180) are design choices fixed before testing, not consensus values. Data sufficiency (14 days, 70% wear) is ATTD 2019.
- Temporal check on Shanghai: Confirmed/Review/Not seen came back 55/35/8% (lows) and 79/36/4% (highs). `results/patterns.json`.
- Evidence curation design (same-publication grounding, exact-quote gate, abstention, per-publication vote, conflict flag, audit export): OpenCurateGPT `app.R` (`noble_v6_claim_verbatim`, `opencurate_publication_direction_verdict`, `opencurate_quote_is_background`), moved from gene–drug–cancer to intervention–outcome–population. Added here: one vote per registered trial, within-group gate, interval-includes-no-effect gate.
- Source: Europe PMC REST API (MEDLINE records). Accuracy: `results/evidence-benchmark.json`.

## Gaps this repo should close next
1. Alert utility: calibrated-risk rule done (Shanghai: PPV 11% → 22%, alerts 8.9 → 3.9 / 24 h at pt 0.1, net benefit positive 0.02–0.3). Next: per-patient online recalibration of risk (raw risk over-predicts ~2×); alert suppression after a recent alert (alarm grouping).
2. Real-data validation: Shanghai T1DM/T2DM done (retrospective, single centre). OhioT1DM harness ready (DUA). Then T1DEXI (5-min Dexcom, US, T1D).
3. Personalisation: on Shanghai the fine-tuned population network is best and most stable among networks; replicate in T1D-heavy 5-min cohorts.
4. Subgroups: type, sex, age and HbA1c done on Shanghai; sensor type, ethnicity and paediatrics need multi-cohort data.
5. Prospective silent-mode evaluation; federated training across sites; clinician rating of interpretations (Study B).

## Research miner
- Sources: Europe PMC REST API (MEDLINE and preprints), ClinicalTrials.gov API v2. Accuracy: `results/mining-benchmark.json`.
- Pooling: REML with Hartung-Knapp interval; checked against the metafor BCG vaccine example (estimate -0.7145, tau² 0.3132, SE 0.1798).
- External check, closed-loop vs control, time in range (records from Europe PMC, 23 December 2026): +11.38 points (95% CI 9.01–13.76), [doi:10.2337/dc23-0504](https://doi.org/10.2337/dc23-0504); +11.74 (9.37–14.12), [doi:10.4093/dmj.2024.0130](https://doi.org/10.4093/dmj.2024.0130); +11.5 (9.3–13.7) in children, [doi:10.1001/jamapediatrics.2025.2740](https://doi.org/10.1001/jamapediatrics.2025.2740).
- Design choices, not consensus values: 3-trial minimum, 2-year limit for "no result found", plausibility limits (HbA1c 3 points, time in range 40, time below range 15).

## Transport study and two-number warning
- Data: DiaData v3 (doi:10.5281/zenodo.17285631, CC BY-NC 4.0; arXiv:2508.09160), which compiles 13 type 1 studies, eight of them from the Jaeb Center.
- Gap: of glucose-prediction studies, 4.0% had external validation, 4.8% calibration, 2.6% net benefit (doi:10.2196/100653).
- Closest work: alert thresholds set in DCLP3 exceeded their false-alert budget in two paediatric cohorts (preprint, doi:10.21203/rs.3.rs-12184264/v1);
  deep-learning forecasts generalise poorly across three datasets (doi:10.1371/journal.pdig.0001633); on one dataset linear models matched nonlinear
  ones (doi:10.3390/s21051647); CGM foundation models did not consistently beat three simple features for metabolic phenotyping (preprint, doi:10.64898/2026.11.28.26369190).
- Why risks shift: sensors were blinded in the older-adult cohort SHD (doi:10.2337/dc15-1426), observed/expected 1.23; closed-loop treatment cut lows in DCLP3 (doi:10.1056/NEJMoa1907863), observed/expected 0.86. An explanation, not a tested cause.
- Limits: 80 mg/dL alarm and straight-line rule stand in for commercial alarms, whose algorithms are proprietary; 15-min steps; CGM only (no insulin, meals, activity);
  people with visible sensors may have treated an approaching low, which turns a true warning into a "false" one; US-heavy, 82% White.
- Robustness (`results/robustness.json`, chosen after the main results): other alarm settings, no shared participants, hidden sensors, outside the US, larger network on 5-minute data (3.1 points better than the two-number model, 1.3–5.0).
- Own past (`results/stage3.json`, registered at osf.io/mkwnj): constants of `WN.own`, 7 days, 288 points and 42 days come from the frozen model and its plan. Data: MetaboNet 1.3 (doi:10.1177/19322968261441637), Loop, IOBP2, FLAIR and DCLP5, non-commercial research use.
  That alerts do not use it is a design choice: only the risk figure was tested.

## Clinic list (PubMed, 23 December 2026)
- Limits: Battelino 2019 (doi:10.2337/dci19-0028). Older/high-risk adults: <1% below 70, >50% in range, <10% above 250. Prolonged event: 2 h or more below 54.
- Prior art: Stanford's list cut review time from 3.2 to 1.3 min per patient per week (Ferstad 2021, doi:10.1111/pedi.13256); in 2021 it changed to put readings below 54 first, with no significant change in time in range (doi:10.1016/j.ijmedinf.2025.106050). The idea is not new; the open, in-browser version and the multi-cohort test are ours.
- Change since the two weeks before: 14 days estimate 3-month time in range with R² 0.84–0.86 (Riddlesworth 2018, doi:10.1089/dia.2017.0455), so two reports from one person differ by chance. Our test (`scripts/change.js`, `results/change.json`, 1,025 people, alternating weeks of one month): time in range differs by ≥5 points in 53% and ≥10 in 20% with nothing changed; the app's 99% interval on daily values calls 2.8% (time in range) and 0.8% (below 70). Its 14-day window, 10-day minimum and 99% level are design choices.
- Our test: `results/triage.json`. Lows-first order fixed beforehand; highs-first added after the first result. Patients within a cohort only; closed-loop and blinded-sensor periods are mixed in; not a new validation cohort.

## Closest published work, 2023 onwards (PubMed, 23 December 2026)
- Diab 2026: leave-one-cohort-out over 5 type 1 cohorts, 412 people, glucose forecasts with intervals (abstract read only, doi:10.1016/j.diabres.2026.113672). Closest design to our main study.
- Fang 2026: trained on one study, tested on 6 other datasets and 36 people prospectively; no calibration in the main text (doi:10.1016/j.isci.2026.115294).
- Shao 2024: one outside dataset of 427 people; specificity only (doi:10.2196/56909).

## Check a model (`app/audit.js`)
- Net benefit (decision curve): Vickers & Elkin 2006, [10.1177/0272989X06295361](https://doi.org/10.1177/0272989X06295361).
- At least 100 events and 100 non-events for an external test: Collins et al. 2016, [10.1002/sim.6787](https://doi.org/10.1002/sim.6787).
- Report item numbers: TRIPOD+AI, Collins et al. 2024, [10.1136/bmj-2023-078378](https://doi.org/10.1136/bmj-2023-078378).
- Observed/expected limits 0.80–1.25: our own analysis plan, a design choice. Refusal below 20 people or 10 events: a design choice.
- Trials of AI tools (`app/trials.js`): read in PubMed; each row links its DOI in the app.
