#!/usr/bin/env node
/* How often does "since the two weeks before" cry change when nothing changed? node scripts/change.js data/diadata/work/csv28 [--out results/change.json]
   No-change comparisons are made by dealing each person's 28 days into two halves that span the same weeks: odd against even days, and weeks 1+3 against
   2+4 (this one keeps day-to-day carry-over). At 99% about 1 in 100 should be called. The real comparison, days 15-28 against 1-14, is shown next to them. */
const fs = require('fs'), path = require('path'), GS = require('../app/core.js'), dir = process.argv[2], oi = process.argv.indexOf('--out'), DAY = 864e5;
const deal = { oddEven: d => (d % 2) * 14 + (d >> 1), weeks: d => ((d / 7 | 0) % 2) * 14 + (d / 14 | 0) * 7 + d % 7, real: d => d }, R = Object.fromEntries(Object.keys(deal).map(k => [k, []]));
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.csv')).sort()) {
  const rs = GS.parseCSV(fs.readFileSync(path.join(dir, f), 'utf8')), e = rs[rs.length - 1].t; // days counted back from the last reading, as in the app
  for (const [k, g] of Object.entries(deal)) { const c = GS.change(rs.map(r => { const d = Math.floor((e - r.t) / DAY); return d < 28 ? { t: r.t + (d - g(d)) * DAY, g: r.g } : null; }).filter(Boolean).sort((a, b) => a.t - b.t)); if (c) R[k].push(c); }
}
const pct = (L, k) => +(100 * L.filter(c => c[k].clear).length / L.length).toFixed(1), med = (L, k) => +GS.quantile(L.map(c => (c[k].hi - c[k].lo) / 2), 0.5).toFixed(1);
const moved = (L, x) => +(100 * L.filter(c => Math.abs(c.tir.diff) >= x).length / L.length).toFixed(1); // share of people whose time in range moved by x points or more
const out = Object.fromEntries(Object.entries(R).map(([k, L]) => [k, { people: L.length, tirCalled: pct(L, 'tir'), tbrCalled: pct(L, 'tbr'), tirHalfWidth: med(L, 'tir'), tbrHalfWidth: med(L, 'tbr'), tirMoved5: moved(L, 5), tirMoved10: moved(L, 10) }]));
console.log(JSON.stringify(out, null, 1)); if (oi > 0) fs.writeFileSync(process.argv[oi + 1], JSON.stringify(out, null, 1));
