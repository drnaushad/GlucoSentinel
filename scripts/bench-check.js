#!/usr/bin/env node
/* Does the warning test in the app give the study's own results? node scripts/bench-check.js <dir from bench-check.py> [--out results/bench-check.json]
   Compares app/bench.js with results/benchmark.json (Python) in every cohort. Saves totals and differences only. */
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..'), A = require('../app/audit.js'), B = require('../app/bench.js');
const [dir, , out] = process.argv.slice(2), C = JSON.parse(fs.readFileSync(path.join(root, 'results/benchmark.json'))).cohorts, J = { cohorts: {}, largestDifference: {} }, off = (k, d) => { J.largestDifference[k] = Math.max(J.largestDifference[k] || 0, Math.abs(d)); }, r5 = x => +x.toFixed(5), early = JSON.parse(fs.readFileSync(path.join(dir, 'early.json')));
for (const k of Object.keys(C)) {
  const p = C[k].all, w = C[k].day8, t = A.table(fs.readFileSync(path.join(dir, `${k}.csv`), 'utf8')), o = (J.cohorts[k] = {});
  for (const m of ['two', 'big', 'boost5']) {
    const d = B.read(t, { id: 0, t: 1, g: 2, s: t.head.indexOf(m) }); if (d.problem) { o.problem = d.problem; break; } const c = B.test(d), q = (n, a, b) => { off(n, a - b); return [r5(a), r5(b)]; };
    if (m === 'two') Object.assign(o, { people: [c.people, p.people], points: [c.points, p.points], lows: [c.lows, p.lows], falseAlerts: q('falseAlerts', c.falseAlerts.est, p.false80), alarm: q('caught', c.alarm.est, p.arms.alarm80.caught80.est), trend: q('caught', c.trend.est, p.arms.lineTuned.caught80.est) });
    const a = p.arms[m]; o[m] = { caught: q('caught', c.model.est, a.caught80.est), caughtLow: q('interval', c.model.ci[0], a.caught80.ci[0]), caughtHigh: q('interval', c.model.ci[1], a.caught80.ci[1]), auroc: q('auroc', c.auc, a.auroc.est), oe: q('oe', c.risk.oe.est, a.logoe.est), earlyGain: q('early', c.earlyGain.est, early[k][m]) };
    if (m !== 'two' && c.risk.week) o[m].ownRecord = q('oeOwn', c.risk.week.after.est, w.arms[m === 'big' ? 'ownBig' : 'ownBoost5'].logoe.est);
  }
  console.log(k, JSON.stringify(o));
}
for (const k in J.largestDifference) J.largestDifference[k] = r5(J.largestDifference[k]); console.log(J.largestDifference); if (out) fs.writeFileSync(out, JSON.stringify(J, null, 1) + '\n');
