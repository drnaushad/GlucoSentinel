const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const WN = require('../app/warn.js'), GS = require('../app/core.js'), MX = require('../app/mining.js'), root = path.join(__dirname, '..');
const people = (n, seed, shift = 0) => Array.from({ length: n }, (_, i) => WN.scan(GS.simulate(14, seed + i).map(r => ({ t: r.t, g: Math.max(40, Math.round(r.g + shift)) }))));
const file = o => JSON.stringify({ kind: 'GlucoSentinel clinic summary', version: 1, clinic: 'A', date: '2026-12-01', patients: 30, days: 400, events: 90, lows: 200, expected: 200, oe: 1, se: 0.05, at80: {}, fall: {}, ...o });
test('a clinic summary holds totals only and gives back the same result', () => {
  const S = people(22, 100), c = WN.clinic(S), x = WN.summary(c, ' North ', '2026-12-24'), t = JSON.stringify(x);
  assert.deepEqual(Object.keys(x), ['kind', 'version', 'clinic', 'date', 'patients', 'days', 'events', 'lows', 'expected', 'oe', 'se', 'at80', 'fall']); assert.ok(t.length < 500);
  assert.equal(x.lows, S.reduce((a, s) => a + s.lows, 0)); assert.ok(Math.abs(WN.readSummary(t).oe - c.oe) < 1e-4); assert.ok(Math.abs(Math.log(c.ci[1] / c.ci[0]) / 3.92 - c.se) < 0.35 * c.se);
});
test('small clinics, unnamed clinics and other files are refused', () => {
  assert.throws(() => WN.summary(WN.clinic(people(8, 1)), 'A', '2026-12-24'), /20 records/); assert.throws(() => WN.summary(WN.clinic(people(22, 100)), ' ', '2026-12-24'), /name/);
  for (const bad of ['x', '{}', '[1]', 'null', file({ patients: 5 }), file({ oe: 2 }), file({ expected: 0 }), file({ se: null }), file({ lows: 1e9 }), file({ date: 'today' }), file({ clinic: 7 })]) assert.throws(() => WN.readSummary(bad), Error, bad);
});
test('clinics are pooled once each, the newest summary counts, change over time is flagged', () => {
  const r = o => WN.readSummary(file({ ...o, lows: 200 * (o.oe || 1), expected: 200 })), same = ['A', 'B', 'C', 'D'].map((clinic, i) => r({ clinic, oe: [1, 1.02, 0.98, 1.01][i], se: 0.03 }));
  assert.equal(WN.many(same.slice(0, 2), MX.meta).verdict, 'TooFew'); const m = WN.many(same, MX.meta); assert.equal(m.verdict, 'Holds'); assert.ok(m.pi[0] <= m.ci[0] && m.pi[1] >= m.ci[1]);
  assert.equal(WN.many([0.5, 0.52, 0.55, 0.5].map((oe, i) => r({ clinic: 'c' + i, oe })), MX.meta).verdict, 'Wrong'); const v = WN.many([0.6, 1, 1.5, 1].map((oe, i) => r({ clinic: 'c' + i, oe })), MX.meta); assert.equal(v.verdict, 'Varies'); assert.deepEqual(v.off.map(x => x.oe), [0.6, 1.5]);
  const d = WN.many([...same, r({ clinic: 'a ', date: '2027-03-01', oe: 1.4 })], MX.meta); assert.equal(d.k, 4); const a = d.rows.find(x => x.oe === 1.4); assert.ok(a.drift.clear && a.drift.from === 1); assert.equal(d.rows.filter(x => x.drift).length, 1);
});
test('the equity table in the app is the calculated one', () => {
  const E = JSON.parse(fs.readFileSync(path.join(root, 'results/equity.json'))), html = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8'), f = v => `${v.est.toFixed(2)} (${v.ci[0].toFixed(2)}–${v.ci[1].toFixed(2)})`;
  for (const [k, g] of Object.entries(E.groups)) { assert.ok(html.includes(`<td>${g.patients.toLocaleString('en-US')}</td><td>${f(g.oe)}</td><td>${Math.round(100 * g.caught.est)}%</td><td>${g.false24.est.toFixed(1)}</td>`), k); assert.ok(g.oe.est > 0.8 && g.oe.est < 1.25); }
});
