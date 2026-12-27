# Review checks on the four Stage 3 studies (exploratory)

Written on 25 December 2026, before checks 1 to 5 were run. The registered Stage 3 result was known, so everything here is exploratory. No model is refitted, no registered test is repeated and no verdict changes. Checks 0 were run on 25 December before this file was written.

All checks use the frozen models and the decision points of the registered test (from day 8, at least 288 earlier points). Gains are pooled with REML and Hartung-Knapp intervals, and by resampling people.

0. Already seen: risk bands, share of people within 0.8 to 1.25, groups, other fixed alarms, a formula without fitting (two-number risk x (lows seen + 10) / (lows expected + 10)), and lows that could not be judged.
1. **Imitated predictive alerts.** "Low soon": the last 15-minute change continued for 20 minutes reaches 55 mg/dL or less, after the published description of one product (doi:10.1089/dia.2018.0359). "Low soon or below 80" adds the 80 mg/dL alarm. "Below 70 in 20 minutes" uses the same line. These are our imitations on 15-minute readings, not the products. The two-number model is compared at the same false alerts, for all lows and for lows below 54 mg/dL.
2. **Night and early notice.** Gain over the 80 mg/dL alarm for lows starting from 00:00 to 06:00, and for lows flagged at least 30 minutes ahead.
3. **Missing readings.** Decision points then need only the current and the previous slot and at least one of the next two. Reported: share of lows judged, observed/expected, gain. Also the mean risk where both next slots are missing, against the mean where they are not.
4. **Fixed 10% risk limit.** Own record minus two numbers: false alerts per 24 hours and lows caught, with intervals; spread of false alerts between people.
5. **Loop recount.** Observed/expected recalculated from the raw file with separate code, as already done for the other three.

**Added after checks 1 to 5 were seen, before check 6 was run**

6. **The predictive alert in the earlier cohorts.** Check 1 showed almost no gain over "below 70 in 20 minutes" in Stage 3. The same comparison is made in the 11 pooled Stage 1 cohorts (two-number model trained on the other cohorts) and the four Stage 2 cohorts (frozen model), on all their decision points. Reported whichever way it falls.
