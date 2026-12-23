---
description: Run GlucoSentinel tests and held-out forecast validation, then summarise against the safety checklist.
argument-hint: "[file.csv] [--horizon 30] [--alpha 0.1]"
allowed-tools: Bash(node --test:*), Bash(node scripts/evaluate.js:*), Read
---

1. Run `node --test`. Stop and report if anything fails.
2. Run `node scripts/evaluate.js $ARGUMENTS`.
3. Report in a short table: MAE vs persistence MAE, RMSE, interval coverage vs nominal, sensitivity (tp/fn), specificity, PPV.
4. Flag: coverage off nominal by >5 points, model not beating persistence, fewer than 20 test lows (unstable sensitivity).
5. State the data source (synthetic or file) and that this is not clinical validation.
