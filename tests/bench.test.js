const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const B = require('../app/bench.js'), A = require('../app/audit.js'), GS = require('../app/core.js'), WN = require('../app/warn.js'), f = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const open = (text, over) => { const t = A.table(text), m = { ...B.guess(t.head), ...over }; return B.read(t, m); }, D = B.demo(GS, WN), d = open(D), c = B.test(d), info = { date: '2026-12-27', left: 0, blank: d.blank, unused: 0, demo: true };
const lines = fn => { const L = D.split('\n'); return [L[0], ...L.slice(1).map((l, i) => { const q = l.split(','); return fn(q, i, L).join(','); })].join('\n'); };
test('the app gives the results of the study code in all 19 cohorts', () => {
  const J = JSON.parse(f('results/bench-check.json')), S = JSON.parse(f('results/benchmark.json')), L = J.largestDifference; assert.deepEqual(Object.keys(J.cohorts).sort(), Object.keys(S.cohorts).sort());
  assert.ok(L.caught < 0.003 && L.falseAlerts < 0.002 && L.oe < 0.002 && L.oeOwn < 0.002 && L.auroc < 0.001 && L.interval < 0.02 && L.early < 0.01);
  for (const [k, r] of Object.entries(J.cohorts)) { const s = S.cohorts[k].all; assert.equal(r.people[0], s.people); assert.ok(Math.abs(r.lows[0] / s.lows - 1) < 0.005); assert.equal(r.big.caught[1], +s.arms.big.caught80.est.toFixed(5)); }
});
test('lows, false alerts and points agree with the scan of the clinic check, written separately', () => {
  let lows = 0, fa = 0, hit = 0, points = 0, y = 0; const by = {}; for (const l of D.split('\n').slice(1)) { const q = l.split(','); (by[q[0]] ??= []).push({ t: B.stamp(q[1]), g: +q[2] }); }
  for (const R of Object.values(by)) { const s = WN.scan(R); lows += s.events; fa += s.at80.false; hit += s.at80.caught; points += s.points; y += s.lows; }
  assert.equal(c.lows, lows); assert.equal(c.points, points); assert.ok(Math.abs(c.falseAlerts.est - fa / (points / 96)) < 1e-9); assert.ok(Math.abs(c.alarm.est - hit / lows) < 1e-9); assert.ok(Math.abs(c.risk.oe.est * d.P.reduce((s, p) => s + p.s.model.reduce((a, b) => a + b, 0), 0) - y) < 1e-6);
});
test('the trend alert against itself is no better, noise is worse, and a score that knows the future is flagged', () => {
  const same = B.test(open(lines((q, i, L) => { const p = L[i].split(','); return [q[0], q[1], q[2], p[0] === q[0] ? -(+q[2] + (10 / 15) * (q[2] - p[2])) : '']; }))); assert.ok(Math.abs(same.gain.est) < 1e-9); assert.equal(same.warn, 'Same'); assert.equal(same.risk, undefined);
  const r = A.rng(5), noise = B.test(open(lines(q => [q[0], q[1], q[2], r().toFixed(4)]))); assert.equal(noise.warn, 'Worse'); assert.ok(noise.earlyGain.ci[1] < 0); assert.ok(Math.abs(same.earlyGain.est) < 0.1);
  const oracle = B.test(open(lines((q, i, L) => { const n = [L[i + 2], L[i + 3]].map(l => (l || '').split(',')).filter(p => p[0] === q[0]); return [q[0], q[1], q[2], n.some(p => +p[2] < 70) ? 0.99 : 0.01]; }))); assert.ok(oracle.leak); assert.equal(oracle.warn, 'Better');
});
test('risks that run high are found, and the own record moves them toward the truth using the past only', () => {
  assert.equal(c.risk.right, 'High'); const w = c.risk.week; assert.ok(Math.abs(Math.log(w.after.est)) < Math.abs(Math.log(w.before.est)) && w.shareAfter > w.shareBefore);
  const cutAt = 10 * 96, half = open(lines((q, i) => (i % (14 * 96) < cutAt ? q : [q[0], q[1], q[2], '']))), full = B.test(d); assert.ok(half.blank > 0 && B.test(half).points < full.points); // points without a score count for no method
});
test('files: units, zones, words for low, missing scores, and refusals with a reason', () => {
  const m = B.test(open(lines(q => [q[0], q[1], (q[2] / 18.0156).toFixed(3), q[3]]))); assert.ok(Math.abs(m.model.est - c.model.est) < 0.02); assert.equal(open(lines(q => [q[0], q[1], (q[2] / 18.0156).toFixed(3), q[3]])).mmol, true);
  assert.equal(B.stamp('2026-11-01 08:05'), B.stamp('2026/11/01T08:05:00')); assert.ok(Number.isNaN(B.stamp('2026-02-30 08:05')) && Number.isNaN(B.stamp('01-11-2026 08:05')) && Number.isNaN(B.stamp('8:05'))); assert.equal(B.stamp('1767225600'), B.stamp('2026-01-01 00:00'));
  assert.match(open(D.split('\n').slice(0, 9 * 96).join('\n')).problem, /too few to judge/); assert.match(open(lines(q => [q[0], q[1].slice(11), q[2], q[3]])).problem, /times could not be read/); assert.match(open(lines(q => [q[0], q[1], q[2], 0.1])).problem, /same in every row/);
  assert.match(open(D, { s: 2 }).problem, /chosen twice/); assert.match(open(D, { s: -1 }).problem, /all four/); assert.match(open('a,b\n1,2').problem, /four columns/); const low = open(lines(q => [q[0], q[1], +q[2] < 60 ? 'Low' : q[2], q[3]])); assert.equal(low.lows, d.lows);
});
test('the report holds totals only and says what the test cannot show', () => {
  const r = B.report(c, info); assert.ok(!/demo\d|NaN|undefined/.test(r)); for (const s of ['SYNTHETIC DEMO', 'new to the model', 'prospective trial', 'needs its own test', 'simple imitation']) assert.ok(r.includes(s), s);
});
test('numbers quoted on the page come from the result files', () => {
  const h = f('app/index.html'), P = JSON.parse(f('results/benchmark.json')).pooled['all19|day8'].minus, S = JSON.parse(f('results/stage4.json')), n = x => Math.abs(100 * x).toFixed(1), v = k => { const q = P[k].caught80.meta; return [n(q.est), n(q.ci[0]), n(q.ci[1])]; };
  const [b, b0, b1] = v('big|lineTuned'), [t, t0, t1] = v('two|lineTuned'), g = JSON.parse(f('results/stage4-digits.json')).main.gainOverLine.map(n); assert.ok(h.includes(`caught ${v('alarm80|lineTuned')[0]} points more lows than the alarm`)); assert.ok(h.includes(`added ${b} points to that (${b0} to ${b1}, exploratory)`)); assert.ok(h.includes(`difference ${t} points, ${t0} to ${t1}`));
  assert.equal(S.main.verdicts.warnings, false); assert.ok(h.includes(`caught ${g[0]} points more lows than the trend alert (${g[1]} to ${g[2]})`) && h.includes('this was not confirmed, and the app does not use it'));
});
test('a file with several people is never read as one patient', () => {
  const mk = (h, id) => [h, ...Array.from({ length: 200 }, (_, i) => `${id(i)},2026-01-0${1 + Math.floor(i / 100)} ${String(Math.floor((i % 100) / 12)).padStart(2, '0')}:${String(((i % 100) % 12) * 5).padStart(2, '0')},120`)].join('\n');
  assert.match(GS.problem(GS.parseCSV(mk('patient_id,time,glucose', i => `p${i % 2}`))), /readings of 2 people/); assert.match(GS.problem(GS.parseCSV(mk('id,time,glucose', i => i % 3))), /3 people/);
  for (const [h, id] of [['ID,time,glucose', i => i], ['Patient ID,time,glucose', () => 7]]) { const r = GS.parseCSV(mk(h, id)); assert.equal(GS.problem(r), ''); assert.equal(r.length, 200); }
});
test('early notice: a scan written separately gives the same share, and the page quotes the result files', () => {
  // one cut-off, plain loops: lows with an alert 30, 45 or 60 minutes before
  const cut = -c.at.cut, by = {}; let hit = 0; for (const p of d.P) by[p.id] = p; for (const p of d.P) { const on = new Set(p.u.filter((_, j) => p.s.model[j] >= c.at.cut)); for (const e of p.ev) if ([2, 3, 4].some(k => on.has(e - k))) hit++; }
  assert.ok(cut < 0 && Math.abs(hit / d.lows - c.earlyModel.est) < 0.03 && c.earlyModel.est <= c.model.est);
  const E = JSON.parse(f('results/depth-early.json')), W = JSON.parse(f('results/depth.json')), h = f('app/index.html'), plan = require('crypto').createHash('sha256').update(fs.readFileSync(path.join(__dirname, '../docs/DEPTH_CHECKS.md'))).digest('hex'), n = x => (100 * x).toFixed(1), t = v => `${n(v.est)} points`, r = v => `(${n(v.ci[0])} to ${n(v.ci[1])})`;
  assert.equal(E.plan, plan); assert.equal(W.plan, plan); const a = E.minus.notice30.ownBig.meta, b = E.stage4.minusEarly.notice30.ownBig; assert.ok(h.includes(`${n(a.est)} points more ${r(a).replace(')', '')}`) && h.includes(`${t(b)} ${r(b)}`));
  assert.ok(h.includes(`flagged ${Math.round(100 * E.caught.notice30.ownBig.meta.est)}% of lows at least 30 minutes ahead, against ${Math.round(100 * E.caught.notice30.trendEarly.meta.est)}%`)); assert.ok(Object.values(E.byCohort).every(v => v.ownBig.est > 0)); assert.ok(E.minus.notice30.two.meta.ci[0] < 0);
  const H = W.why.heldOut; assert.ok(h.includes(`${H.firstWeek.within} of 19 data sets within the limits, against ${H.none.within} without`));
});
