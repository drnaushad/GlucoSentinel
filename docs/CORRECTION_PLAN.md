# Can a clinic correct the risk figure with its own records? (exploratory)

Written 24 December 2026, before this analysis was run. **Exploratory:** it was planned after the registered test had shown that the two-number risk
runs too high in all four confirmation cohorts (observed/expected 0.62 to 0.73). It is not part of the registration, changes no registered verdict
and refits no model. A clinic would need to confirm it on its own later records.

*Changed before the run:* the first draft learned the correction from the same people's earlier days. The project rule is to learn on other patients only, so the test
below uses other people **and** later days.

**Correction.** One number per clinic: a shift added to the log-odds of the frozen two-number risk so that expected lows equal observed lows in the
records used to learn it. Nothing else changes. The red warning (risk of 10% or more, or a fall that would end below 70 mg/dL) keeps using the uncorrected risk.

**Test, in each of the four cohorts (AZT1D, T1D-UOM, BrisT1D, Meal Time).** Learn from the first 14 days of a random half of the people; test on the days after day 14 of the
other half. 500 random halves, seed 1. A person needs at least 3 days of decision points in the part used.

**Measures.** Observed/expected before and after: median, 2.5th and 97.5th percentile over the 500 halves, and the share of halves within 0.80 to 1.25.

**Rule, fixed now.** The app offers the correction only if, in at least three of the four cohorts, the median after correction is within 0.80 to 1.25 **and** at least 80% of the
halves are within it, and in no cohort is the median further from 1 than before (log scale). Otherwise the app offers no correction. The result is reported either way.

**Described only.** The same with 5, 10 and all available people to learn from; the calibration slope after correction; the risk band of 10% and over.
