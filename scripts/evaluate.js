#!/usr/bin/env node
// Usage: node scripts/evaluate.js [file.csv] [--horizon 30] [--alpha 0.1] [--model ridge|mlp|ensemble] [--mondrian] [--compare]
const fs = require('fs');
const GS = require('../app/core.js');
const a = process.argv.slice(2), opt = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
const file = a.find((x, i) => !x.startsWith('--') && !(a[i - 1] || '').match(/^--(horizon|alpha|model|alert)$/));
const rs = file ? GS.parseCSV(GS.decode(fs.readFileSync(file))) : GS.simulate(28, 11);
const r = x => (typeof x === 'number' ? +x.toFixed(3) : x);
const round = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v.map(e => (typeof e === 'object' ? round(e) : r(e))) : v && typeof v === 'object' ? round(v) : r(v)]));
if (GS.problem(rs)) { console.error(`${file} cannot be used: ${GS.problem(rs)}`); process.exit(1); }
const m = GS.metrics(rs), opts = { horizon: +(opt('--horizon') ?? 30), alpha: +(opt('--alpha') ?? 0.1), alert: (opt('--alert') ?? 'interval') === 'interval' ? 'interval' : +opt('--alert') };
const out = {
  source: file || 'synthetic (seed 11, 28 days)', unit: rs.unit,
  metrics: round(Object.fromEntries(Object.entries(m).filter(([k]) => !['l1', 'l2'].includes(k)))),
  events: { below70: m.l1.length, below54: m.l2.length },
  targets: Object.fromEntries(GS.TARGETS.map(t => [GS.say(t.label), t.ok(m) ? 'met' : 'not met']))
};
try {
  if (a.includes('--compare')) out.comparison = GS.compare(rs, opts).map(round);
  else {
    const f = GS.fit(rs, { ...opts, model: opt('--model') || 'ridge', mondrian: a.includes('--mondrian') });
    const { monitor, ...test } = f.test;
    out.forecast = { model: f.kind, mondrian: f.mondrian, alert: f.alert, horizon: f.horizon, alpha: f.alpha, intervalHalfWidth: r(f.q),
      bandHalfWidths: f.qG.map(r), nTrain: f.nTrain, nCal: f.nCal, nTest: f.nTest, test: round(test) };
  }
} catch (e) { out.forecast = { error: e.message }; }
console.log(JSON.stringify(out, null, 2));
