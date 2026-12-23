#!/usr/bin/env node
/* Does a "Confirmed" pattern come back? Tier from the first half of each record's days, outcome from the second half.
   node scripts/patterns.js data/shanghai [--out results/patterns.json] */
const fs = require('fs'), path = require('path'), GS = require('../app/core.js');
const dir = process.argv[2], oi = process.argv.indexOf('--out'), coh = JSON.parse(fs.readFileSync(path.join(dir, 'cohort.json')));
const meta = Array.isArray(coh) ? Object.fromEntries(coh.map(c => [c.id || c.file, c])) : coh, rows = []; let recs = 0;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.csv')).sort()) {
  const rs = GS.parseCSV(fs.readFileSync(path.join(dir, f), 'utf8')), id = f.replace(/\.csv$/, ''), step = GS.inferStep(rs), mid = new Date(meta[id]?.mid || (rs[0].t + rs[rs.length - 1].t) / 2).setHours(0, 0, 0, 0);
  const A = GS.patterns(rs.filter(r => r.t < mid), step), B = GS.patterns(rs.filter(r => r.t >= mid), step); recs++;
  A.forEach((a, i) => { if (a.days >= 1 && B[i].days >= 3) rows.push({ cohort: meta[id]?.cohort, patient: String(meta[id]?.patient ?? id.split('_')[0]), kind: a.kind, part: a.part, tier: a.tier, k: a.hits, n: a.days, later: B[i].rate, back: B[i].rate >= 0.2 }); });
}
const lcg = s => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
function ci(sel, stat) { // patient-cluster bootstrap
  const by = {}; rows.forEach(r => (by[r.patient] ??= []).push(r)); const P = Object.values(by), rnd = lcg(1), v = [];
  for (let b = 0; b < 1000; b++) { const s = [].concat(...Array.from({ length: P.length }, () => P[Math.floor(rnd() * P.length)])).filter(sel); if (s.length) v.push(stat(s)); }
  v.sort((a, b) => a - b); return [v[Math.floor(0.025 * v.length)], v[Math.floor(0.975 * v.length)]];
}
const out = { records: recs, patients: new Set(rows.map(r => r.patient)).size, judged: rows.length, outcome: 'pattern present on ≥20% of assessable days in the second half', tiers: [] };
console.log(`${recs} records, ${out.patients} patients, ${rows.length} pattern checks\n\nkind  tier           n    came back (95% CI)      days affected later`);
for (const kind of ['low', 'high']) for (const tier of ['Confirmed', 'Review', 'NotSeen', 'Insufficient', 'any seen']) {
  const sel = r => r.kind === kind && (tier === 'any seen' ? r.k > 0 : r.tier === tier), S = rows.filter(sel); if (!S.length) continue;
  const f = s => mean(s.map(r => +r.back)), c = ci(sel, f), o = { kind, tier, n: S.length, back: f(S), ci: c, laterRate: mean(S.map(r => r.later)) }; out.tiers.push(o);
  console.log(`${kind.padEnd(5)} ${tier.padEnd(12)} ${String(S.length).padStart(4)}    ${(100 * o.back).toFixed(0)}% (${c.map(x => (100 * x).toFixed(0)).join('–')})`.padEnd(48), `${(100 * o.laterRate).toFixed(0)}%`);
}
const cohorts = [...new Set(rows.map(r => r.cohort))].filter(Boolean); // per cohort: Confirmed low patterns
if (cohorts.length > 1) { out.byCohort = {}; console.log('\nConfirmed low patterns that came back, by cohort');
  for (const c of cohorts) { const S = rows.filter(r => r.cohort === c && r.kind === 'low' && r.tier === 'Confirmed'); out.byCohort[c] = { patients: new Set(rows.filter(r => r.cohort === c).map(r => r.patient)).size, n: S.length, back: S.length ? mean(S.map(r => +r.back)) : null }; console.log(`  ${c.padEnd(14)} ${out.byCohort[c].patients} patients, ${S.length} patterns: ${S.length ? (100 * out.byCohort[c].back).toFixed(0) + '%' : '–'}`); } }
if (oi > 0) { fs.writeFileSync(process.argv[oi + 1], JSON.stringify(out, null, 1)); console.log('\nsaved', process.argv[oi + 1]); }
