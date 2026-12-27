# Depth checks: who benefits, and why the risk is wrong (exploratory)

Written on 27 December 2026, before `scripts/depth.py` was run. All cohorts had been opened and all main results were known, so everything here is exploratory. No frozen model is refitted, no registered test is run again, no verdict changes. The four Stage 4 datasets are not used. Everything is reported whichever way it falls.

Data: the 19 type 1 cohorts and saved predictions of the benchmark (`docs/BENCHMARK_PLAN.md`), decision points from day 8. Each prediction comes from a model that did not see that cohort.

## A. Does the comparison with the trend alert hold where it matters?
Lows caught, minus the 10-minute trend alert at the same false alerts (those of the 80 mg/dL alarm), for: two readings, boosted trees and the larger network on 5-minute readings, and that network with the own record.
1. By kind of low: all; reaching below 54 mg/dL; starting from 00:00 to 06:00; flagged at least 30 minutes ahead. Pooled as in the benchmark (REML with Hartung-Knapp, and people resampled). Night needs a clock time and is left out where a cohort has none.
2. By person (Stage 1 and 3, where age, sex and ethnicity are recorded): under 13, 13 to 17, 18 to 25, 26 to 64, 65 and over; female, male; White non-Hispanic, Hispanic, Black, Asian. People of a group are analysed together and resampled 500 times; false alerts are matched inside the group. Groups under 20 people or 50 lows are not reported.
Rule: "holds" if both intervals (1) or the interval (2) are above 0; "no gain shown" otherwise. No test between groups.

## B. What predicts that a person's risk figure will be wrong?
The two-reading risk is wrong for a person when lows observed / lows expected (O/E) differs from 1. Five things are measured in the first 7 days only; O/E is counted from day 8, so nothing in the outcome period enters.
- mean glucose; coefficient of variation; share of readings below 70 mg/dL; speed (SD of the 15-minute changes); and, from the baseline form, age under 18 (Stage 1 and 3).
1. Poisson regression of O with log E as offset, one row per person, each measure per SD, together and one at a time. Intervals from resampling whole cohorts (1,000 draws). A measure "explains" if its interval in the joint model excludes 1.
2. Out of sample: the model (without age) is fitted in 18 cohorts and corrects the 19th. Compared with no correction and with the own record: cohorts with O/E within 0.80 to 1.25, SD of log O/E between cohorts, and between people with at least 5 expected lows.

## C. Does insulin delivery explain it?
Loop, IOBP2, FLAIR and DCLP5 store insulin every 5 minutes. All points with a two-reading risk of 10% or more are split by the basal insulin delivered in the 30 minutes before: none (suspended) or some. Points where any of the six values is missing are left out.
Measure: O/E when suspended divided by O/E when not, inside each person (Mantel-Haenszel over people, with E as exposure), people resampled 500 times.
Reading, fixed now: below 1 means that the same readings are followed by fewer lows once the pump has stopped insulin, which supports automated delivery as a reason for risks that are too high. Above 1 means that the pump stops when a low is more likely than two readings show; insulin data would then add information, and this check could not support that reason. It is an association in either case, not an effect of the pump.

**Added after the early-notice results (A1) of the first five Stage 1 cohorts were seen, before any pooled result, and before D or E was run**

In those five cohorts the larger network's advantage was much bigger for lows flagged at least 30 minutes ahead (about 11 to 15 points) than for lows caught at all. Two checks could overturn this.

## D. Is it an unfair comparator?
The trend alert's look-ahead was chosen to catch lows at all, not early. Here it is chosen again (0, 10, 15, 20, 30, 45 or 60 minutes) as the one that flags most lows at least 30 minutes ahead in the other Stage 1 cohorts, at the same false alerts; for Stages 2 to 4, in all Stage 1 cohorts. The two-reading model is compared with it too. Pooled as in A1. The early-notice claim is made only against this stronger alert, and only if both intervals are above 0.

## E. Does it hold in the four Stage 4 datasets?
The registered test there is over and is not repeated; its verdict (not confirmed) stands. It judged lows caught at all. Early notice at equal false alerts was not calculated there; the median warning time of each method was, and is known. With the same frozen models and code for reading and predicting, 57 people together, resampled 2,000 times within datasets: larger network with own record minus the early-tuned trend alert, lows flagged at least 30 minutes ahead. "Repeated" if the interval is above 0. Exploratory, because the data had been opened.
