# Does a person's own record make the risk figure right in a new clinic? (exploratory)

Written 24 December 2026, before this analysis was run. **Exploratory:** planned after the registered test showed that the two-number risk runs too high in all four
confirmation cohorts, and after a clinic-wide correction failed its rule ([CORRECTION_PLAN.md](CORRECTION_PLAN.md)). It changes no registered verdict and no frozen model.
All cohorts used here have been opened before. A positive result needs a new registered test in cohorts nobody here has opened.

**Idea.** Two people with the same two readings do not have the same risk: one often stops short of 70 mg/dL, the other does not. Their own past shows which.

**Model ("own record").** log-odds = a + b × (log-odds of the two-number risk) + c × h, where h = ln((O + k) / (E + k)). O is how many of this person's earlier decision
points were followed by a low within 30 minutes, E how many the two-number risk expected. Only points whose 30 minutes had already passed count. With no past, h = 0.
a, b, c and k (1, 3, 10 or 30, by lowest log loss) are learned from **other people in other cohorts** only. Nothing is fitted on the person or the clinic; the past is an input, like glucose.

**Where it is judged.** Decision points at least 7 days after the person's first reading and with at least 288 earlier decision points (3 days). Both models on the same points.
- *Set 1:* the Stage 1 type 1 cohorts with at least 10 people and 50 lows there, each predicted from all the others.
- *Set 2:* AZT1D, T1D-UOM, BrisT1D, Meal Time, predicted from all 13 Stage 1 type 1 cohorts, with the frozen two-number model.

**Rule, fixed now.** The own-record risk is called better only if all three hold:
1. Set 1: the 95% prediction interval of observed/expected for a new cohort (REML) lies within 0.80 to 1.25.
2. Set 2: observed/expected lies within 0.80 to 1.25 in at least three of the four cohorts, and in none further from 1 than the two-number risk (log scale).
3. Both sets: at the false alerts of an 80 mg/dL alarm it does not catch fewer lows than the two-number risk (lower 95% limit of the pooled difference above −1 point).

**Described only.** Each person's own observed/expected (spread, and share within 0.5 to 2); calibration slope; Brier score; type 2 diabetes (Shanghai); every 7 days of record.
The result is reported either way. The app changes only if all three hold, and then says that a new test is still needed.
