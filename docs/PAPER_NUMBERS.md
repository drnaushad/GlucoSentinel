# Numbers in the paper and where they come from

Made by `node scripts/paper-check.js docs/PAPER_NUMBERS.md`; do not edit by hand. Gains are percentage points of lows caught, at equal false alerts, with 95% confidence intervals unless stated.

| Part | Number | In the paper | Recomputed | Source in `results/` |
| --- | --- | --- | --- | --- |
| Cohorts | People in all 24 cohorts | 3,256 | 3,256 | transport.json, confirmation.json, stage3.json, stage4.json, stage5.json |
| Cohorts | Stage 1 people, lows | 1,702; 34,401 | 1,702; 34,401 | transport.json |
| Cohorts | Stage 2 people, lows | 90; 1,790 | 90; 1,790 | confirmation.json |
| Cohorts | Stage 3 people, lows | 1,386; 28,426 | 1,386; 28,426 | stage3.json |
| Cohorts | Stage 4 people, lows | 57; 1,358 | 57; 1,358 | stage4.json |
| Cohorts | Stage 5 people, lows | 21; 367 | 21; 367 | stage5.json |
| Cohorts | Women, where sex is recorded | 52% of 2,670 | 52% of 2,670 | who.json |
| Cohorts | Non-Hispanic White, where recorded | 86% of 2,997 | 86% of 2,997 | who.json |
| Cohorts | Age range, 11 development cohorts | 2 to 86 | 2 to 86 | who.json |
| Fixed alarm | Logistic regression over the 80 mg/dL alarm | 15.2 (13.0 to 17.4) | 15.2 (13.0 to 17.4) | transport.json |
| Fixed alarm | Gradient boosting | 15.4 (12.7 to 18.1) | 15.4 (12.7 to 18.1) | transport.json |
| Fixed alarm | Recurrent network | 15.9 (13.3 to 18.4) | 15.9 (13.3 to 18.4) | transport.json |
| Fixed alarm | Two readings, Stage 1 | 16.0 (13.3 to 18.6) | 16.0 (13.3 to 18.6) | transport-extra.json |
| Fixed alarm | Two readings, registered test 1 | 14.8 (12.1 to 17.6) | 14.8 (12.1 to 17.6) | confirmation.json |
| Fixed alarm | Against alarms at 85, 90 and 100 | 9.5, 6.9, 1.8 | 9.5, 6.9, 1.8 | confirmation.json |
| Trend alert | Lows in the benchmark | 56,913 | 56,913 | benchmark.json |
| Trend alert | Trend alert over the fixed alarm | 17.0 (15.3 to 18.8) | 17.0 (15.3 to 18.8) | benchmark.json |
| Trend alert | Four 15-minute models minus trend alert | −1.0 to 0.2 | −1.0 to 0.2 | benchmark.json |
| Trend alert | Boosted trees, 5-minute readings | 3.3 (2.1 to 4.5) | 3.3 (2.1 to 4.5) | benchmark.json |
| Trend alert | Larger network | 4.6 (3.2 to 5.9) | 4.6 (3.2 to 5.9) | benchmark.json |
| Trend alert | Larger network with own record | 5.2 (3.6 to 6.7) | 5.2 (3.6 to 6.7) | benchmark.json |
| Trend alert | Same, expected in a new cohort (95%) | −1.2 to 11.6 | −1.2 to 11.6 | benchmark.json |
| Registered test 3 | Gain over the trend alert (5 needed: not confirmed) | 3.3 (1.9 to 4.7) | 3.3 (1.9 to 4.7) | stage4-digits.json |
| Registered test 3 | Lows caught, network with own record and trend alert | 92.7%, 89.4% | 92.7%, 89.4% | stage4-digits.json |
| Registered test 3 | False alerts per 24 hours | 1.1 | 1.1 | stage4.json |
| Registered test 3 | Two readings minus trend alert | 0.0 (−0.3 to 0.7) | 0.0 (−0.3 to 0.7) | stage4-digits.json |
| Registered test 3 | Observed/expected | 0.97 (0.94 to 1.00) | 0.97 (0.94 to 1.00) | stage4.json |
| Registered test 3 | Spread between people, minus two readings | −0.17 (−0.25 to −0.08) | −0.17 (−0.25 to −0.08) | stage4.json |
| Registered test 1 | One-line rule, lows caught (not confirmed) | 13.6 (10.4 to 16.7) | 13.6 (10.4 to 16.7) | confirmation.json |
| Registered test 1 | One-line rule, false alerts per 24 hours | 0.06 (−0.05 to 0.17) | 0.06 (−0.05 to 0.17) | confirmation.json |
| Registered test 1 | Recurrent network minus two readings | 1.0 (−3.1 to 5.1) | 1.0 (−3.1 to 5.1) | confirmation.json |
| Registered test 1 | Larger network minus two readings | 4.4 (2.4 to 6.5) | 4.4 (2.4 to 6.5) | confirmation.json |
| Registered test 2 | Observed/expected with own record | 0.96 (0.91 to 1.00) | 0.96 (0.91 to 1.00) | stage3.json |
| Registered test 2 | Spread between people | −0.19 (−0.25 to −0.13) | −0.19 (−0.25 to −0.13) | stage3.json |
| Registered test 2 | Lows caught | 0.3 (−1.3 to 1.8) | 0.3 (−1.3 to 1.8) | stage3.json |
| Registered test 2 | Observed/expected by study, before and after | 0.78 to 0.89; 0.93 to 0.99 | 0.78 to 0.89; 0.93 to 0.99 | stage3.json |
| Registered test 2 | People within half to double, before and after | 81%, 97% | 81%, 97% | review.json |
| Registered test 2 | People within 0.80 to 1.25, before and after | 40%, 73% | 40%, 73% | review.json |
| Registered test 2 | Lows seen when the risk said 60% or more | 44% to 59% | 44% to 59% | review.json |
| Registered test 2 | Lows that could not be judged | 28% | 28% | review.json |
| Registered test 4 | Gain in lows flagged at least 30 minutes ahead (5 needed: confirmed) | 6.0 (0.4 to 12.9) | 6.0 (0.4 to 12.9) | stage5-checks.json |
| Registered test 4 | Flagged that early: network with own record, trend alert | 43%, 37% | 43%, 37% | stage5-checks.json |
| Registered test 4 | Network without the own record | 2.4 (−3.2 to 8.8) | 2.4 (−3.2 to 8.8) | stage5-checks.json |
| Registered test 4 | Two readings | −2.2 (−5.7 to 2.0) | −2.2 (−5.7 to 2.0) | stage5-checks.json |
| Registered test 4 | Observed/expected: network with own record, two readings | 1.00 (0.93 to 1.06); 0.80 (0.67 to 0.92) | 1.00 (0.93 to 1.06); 0.80 (0.67 to 0.92) | stage5.json |
| Registered test 4 | Gain with one person left out; versions that would pass | 4.9 to 8.1; 10 of 21 | 4.9 to 8.1; 10 of 21 | stage5-checks.json |
| Early notice | Flagged at least 30 minutes ahead: trend alert, network | 34%, 47% | 34%, 47% | depth-early.json |
| Early notice | Gain, 19 cohorts | 12.5 (11.4 to 13.6) | 12.5 (11.4 to 13.6) | depth-early.json |
| Early notice | Same, expected in a new cohort (95%) | 9.1 to 15.9 | 9.1 to 15.9 | depth-early.json |
| Early notice | Cohorts with a gain above 0 | 19 | 19 | depth-early.json |
| Early notice | Gain, four Stage 4 datasets | 13.2 (9.4 to 17.1) | 13.2 (9.4 to 17.1) | depth-early.json |
| Early notice | Two readings | −0.3 (−1.0 to 0.4) | −0.3 (−1.0 to 0.4) | depth-early.json |
| Early notice | Lows below 54 mg/dL | 6.9 (5.1 to 8.6) | 6.9 (5.1 to 8.6) | depth.json |
| Early notice | Lows at night | 2.8 (1.0 to 4.6) | 2.8 (1.0 to 4.6) | depth.json |
| Early notice | Smallest and largest gain by group | 3.3 to 10.8 | 3.3 to 10.8 | depth.json |
| Risk figures | Stage 1 observed/expected, logistic regression | 0.99 (0.92 to 1.07) | 0.99 (0.92 to 1.07) | transport.json |
| Risk figures | Same, expected in a new cohort (95%) | 0.76 to 1.28 | 0.76 to 1.28 | transport.json |
| Risk figures | Two readings in the four Stage 2 cohorts | 0.62, 0.65, 0.70, 0.73 | 0.62, 0.65, 0.70, 0.73 | confirmation.json |
| Risk figures | Both networks there | 0.63 to 0.77 | 0.63 to 0.77 | confirmation.json |
| Risk figures | Type 2 diabetes | 0.38 (0.30 to 0.45) | 0.38 (0.30 to 0.45) | transport.json |
| Risk figures | First-week time below 70, Stage 2 and Stage 1 | 0.8% to 2.0%; 2.4% to 7.9% | 0.8% to 2.0%; 2.4% to 7.9% | depth-week1.json |
| Risk figures | Cohorts within limits: none, first week | 13, 18 | 13, 18 | depth.json |
| Risk figures | Basal stopped against running | 1.03 (0.88 to 1.20) | 1.03 (0.88 to 1.20) | depth.json |
| Controls | Model scored on shuffled outcomes, AUROC | 0.50 (0.49 to 0.52) | 0.50 (0.49 to 0.52) | benchmark-shuffle.json |
| Controls | Models trained on shuffled outcomes, AUROC | 0.51 (0.05 to 0.95) | 0.51 (0.05 to 0.95) | benchmark-shuffle.json |
| Controls | Repeated pairs inside cohorts, cohorts, copies between cohorts | 14, 5, 0 | 14, 5, 0 | benchmark-copies.json |
| Controls | Chance of passing planned for registered test 4 | 76% | 76% | stage5-power.json |
| Controls | Chance of passing planned for registered test 3 | 84% | 84% | stage4-power.json |
