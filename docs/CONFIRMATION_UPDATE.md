# Update 1 to the confirmation plan (Stage 2)

Written 24 December 2026, after registration (osf.io/96wap) and before any of the four datasets was downloaded or opened. The registered
tests, limits, models and data are unchanged. This update fills in details the plan left open and fixes the analysis script.

## Script
scripts/confirm.py, SHA-256 2678f9ac918df13f856200f8e85e4b84efd44c1d059af62ec23af4e172bbbf05.
It uses the registered transport.py, robust.py and frozen models unedited. It was tested on Stage 1 data only: Stage 1 people written in the four
new file layouts gave the same data as in Stage 1 (for the two mmol/L layouts, up to rounding to 0.1 mmol/L), and 33 published Stage 1 estimates with their intervals were reproduced exactly.

## Details the plan left open
1. **Pooled bootstrap.** People are resampled within each cohort (500 samples; seeds 1 to 4 in the order AZT1D, T1D-UOM, BrisT1D, Meal Time).
   Cohort estimates are averaged with fixed weights: number of low events for lows caught, as the registered robust.py did for its three
   non-US cohorts, and monitored time for false alerts. Intervals are the 2.5th and 97.5th percentiles.
2. **Verdicts.** Every condition of a test must hold in both poolings (REML with Hartung-Knapp, and the bootstrap).
3. **Equal false alerts.** Interpolation along each model's curve, as for the planned Stage 1 outcome.
4. **Which cohorts are pooled.** As in Stage 1: at least 10 people with 3 days of decision points, and at least 50 low events. A cohort below that is
   reported but not pooled. With fewer than three cohorts pooled, no test is confirmed.
5. **Reading the files.** Glucose columns as documented by each dataset. mmol/L is multiplied by 18.0156. All people are used, whatever train/test label
   the dataset gives them. Nothing is filled in. Readings outside 39-401 mg/dL are dropped, as in Stage 1. BrisT1D already stores
   "Low" and "High" as 2.2 and 22.2 mmol/L.
6. **First look.** After download the script first reports structure only (people, readings, spacing, unreadable cells). If a file cannot be read, only
   the reading code may change, and the change is logged below. Then the analysis is run once.

## Added, descriptive only
Each test with one cohort left out; tests 1 to 3 and the risks with out-of-range readings set to 39 or 401 instead of dropped; the
share of readings that do not fall on the sensor's own number steps, as a sign of filled gaps. None of these changes a verdict.

## What to expect, stated in advance
We drew four Stage 1 cohorts at random 1,000 times, with 25, 17, 20 and 28 people, and applied the registered tests:

| Test | Confirmed, if Stage 2 is like Stage 1 |
|---|---|
| 1. One-line rule | 14% |
| 2. Two numbers against 80 mg/dL | 99.7% |
| 3a. No useful advantage of the planned network | 98% |
| 3b. No useful advantage of the larger network | 23% |

With four cohorts the Hartung-Knapp interval is wide, so tests 1 and 3b will probably be "not confirmed" even if the Stage 1 findings are true.
The rules are not loosened. "Not confirmed" for these two tests will be reported as "not shown", not as evidence that the finding is false.

## Changes after this update
1. **24 December 2026, reading code for AZT1D, before the analysis was run.** The data were downloaded after this update was public and only their
   structure was checked (people, readings, spacing, unreadable cells, file names, columns, dates). No low-glucose count and no result was seen.
   The script counted 26 people in AZT1D instead of 25. The archive also holds three leftover working tables in its folder "Visual Statistics"
   (one filed under Subject 3 but named Subject 12, two copies filed under Subject 20 but named Subject 65). They would have mixed one person's
   readings into another person's record and counted one person twice. The script now reads only the folder "CGM Records", which the dataset's
   README names as the main data. AZT1D changes from 26 to 25 people and from 344,179 to 306,712 readings; the 37,467 readings removed are exactly
   the rows of those three tables. The other three datasets are unchanged. One condition was added to one line of scripts/confirm.py. Its new SHA-256 is
   6401aed6b0b9f980c1d1c43788b34a33d2013cb953afd120940f75662d96f522. With it, the 33 published Stage 1 estimates are again reproduced exactly.
   Tests, limits and models are unchanged.
