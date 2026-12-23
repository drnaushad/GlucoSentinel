#!/usr/bin/env node
/* Does the clinic list put the right people first? node scripts/triage.js data/diadata/work/csv28 [--out results/triage.json]
   Fixed before running: rank each cohort's patients on days 1-14, look at days 15-28. Both halves need >=7 days of readings; cohorts need >=20 people.
   Main outcome: share of all events below 54 mg/dL (>=15 min, per day of readings) in days 15-28 that fall to the top 20% of each cohort's list.
   Compared with: highest mean glucose first (what an HbA1c-ordered clinic sees), lowest time in range first, highest GRI first; chance = 20%.
   Also reported: the same for time above 250, because a list that puts lows first must miss some highs. 95% CI: patients resampled within cohort. */
const fs = require('fs'), path = require('path'), GS = require('../app/core.js');
const dir = process.argv[2], oi = process.argv.indexOf('--out'), meta = JSON.parse(fs.readFileSync(path.join(dir, 'cohort.json'))), by = {}, DAY = 864e5;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.csv')).sort()) {
  const id = f.slice(0, -4), rs = GS.parseCSV(fs.readFileSync(path.join(dir, f), 'utf8')), mid = Date.parse(meta[id].mid), step = GS.inferStep(rs), A = rs.filter(r => r.t < mid), B = rs.filter(r => r.t >= mid), d = x => x.length * step * 6e4 / DAY;
  if (d(A) < 7 || d(B) < 7) continue;
  const a = GS.metrics(A, step), b = GS.metrics(B, step); (by[meta[id].cohort] ??= []).push({ ...GS.triage(a), gmi: a.mean, tir: a.tir, gri: a.gri, low: b.l2.length / d(B), high: b.vhigh, sev: b.vlow >= 1 });
}
const C = Object.entries(by).filter(([, L]) => L.length >= 20), RANK = { list: L => GS.rankList(L), highsFirst: L => GS.rankList(L, 'high'), mean: L => [...L].sort((a, b) => b.gmi - a.gmi), tir: L => [...L].sort((a, b) => a.tir - b.tir), gri: L => [...L].sort((a, b) => b.gri - a.gri) };
const share = (cs, r, k, q = 0.2) => { let t = 0, s = 0; for (const [, L] of cs) RANK[r](L).forEach((p, i) => { s += p[k]; if (i < Math.round(q * L.length)) t += p[k]; }); return t / s; };
let x = 1; const rnd = () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296, BS = Array.from({ length: 1000 }, () => C.map(([c, L]) => [c, L.map(() => L[Math.floor(rnd() * L.length)])]));
const ci = f => { const v = BS.map(f).sort((a, b) => a - b); return [f(C), v[25], v[975]].map(z => +z.toFixed(4)); }, all = C.flatMap(([, L]) => L);
const out = { people: all.length, cohorts: C.length, top: 0.2, lows: {}, highs: {}, diffVsMean: ci(c => share(c, 'list', 'low') - share(c, 'mean', 'low')), diffVsGri: ci(c => share(c, 'list', 'low') - share(c, 'gri', 'low')), groups: {}, byCohort: {} };
for (const r of Object.keys(RANK)) { out.lows[r] = ci(c => share(c, r, 'low')); out.highs[r] = ci(c => share(c, r, 'high')); }
for (const g of Object.keys(GS.GROUPS)) { const S = c => c.flatMap(([, L]) => L.filter(p => p.group === g)); if (S(C).length) out.groups[g] = { n: S(C).length, seriousNext: ci(c => { const s = S(c); return s.filter(p => p.sev).length / (s.length || 1); }) }; }
for (const [c, L] of C) out.byCohort[c] = { n: L.length, list: +share([[c, L]], 'list', 'low').toFixed(3), mean: +share([[c, L]], 'mean', 'low').toFixed(3) };
console.log(JSON.stringify(out, null, 1)); if (oi > 0) fs.writeFileSync(process.argv[oi + 1], JSON.stringify(out, null, 1));
