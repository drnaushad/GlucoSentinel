---
name: cgm-metrics
description: Compute, check or explain CGM consensus metrics (TIR, TBR, TAR, GMI, CV, GRI, hypoglycaemia events, AGP) for a glucose CSV or for GlucoSentinel code. Use when asked to analyse CGM data, verify a metric, or change metric code in app/core.js.
---

# CGM metrics

Single source of truth: `app/core.js` (`metrics`, `events`, `agp`, `TARGETS`). Do not reimplement elsewhere.

## Definitions (mg/dL; mmol/L × 18.0156)
| Metric | Definition | Adult target (ATTD 2019) |
|---|---|---|
| TBR level 2 | % readings < 54 | < 1% |
| TBR level 1 | % readings 54–69 | TBR total < 4% |
| TIR | % readings 70–180 | > 70% (older/high-risk > 50%) |
| TAR level 1 | % 181–250 | TAR total < 25% |
| TAR level 2 | % > 250 | < 5% |
| CV | SD / mean × 100 | ≤ 36% |
| GMI (%) | 3.31 + 0.02392 × mean mg/dL | individual |
| GRI | 3.0·VLow + 2.4·Low + 1.6·VHigh + 0.8·High, cap 100; zones A–E by 20 | lower is better |
| Event | ≥ 15 min below threshold, ends after ≥ 15 min at/above | — |
| Sufficiency | ≥ 14 days, ≥ 70% wear | — |

## Steps
1. Analyse a file: `node scripts/evaluate.js path.csv` (prints metrics + forecast validation as JSON).
2. Changing metric code: add or adjust a hand-computed case in `tests/core.test.js` first, then edit, then `node --test`.
3. Report numbers with the period, wear % and unit. Flag data below sufficiency instead of interpreting it.
4. Sources: Battelino 2019 doi:10.2337/dci19-0028; Klonoff 2023 (GRI). Pregnancy targets differ, see Benhalima 2026 doi:10.1016/S2213-8587(25)00335-3; do not apply adult targets to pregnancy.
