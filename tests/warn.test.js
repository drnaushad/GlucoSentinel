const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const W = require('../app/warn.js'), GS = require('../app/core.js'), root = path.join(__dirname, '..'), read = f => JSON.parse(fs.readFileSync(path.join(root, f)));
const S = 900000, rec = g => g.map((v, i) => ({ t: i * S, g: v })).filter(r => !Number.isNaN(r.g));
test('risk uses the frozen coefficients and rises with a faster fall', () => {
  const m = read('results/frozen-models.json').twoNumber, [n, p] = [95, 120], z = m.intercept + m.coef[0] * n / 100 + m.coef[1] * Math.log(n) + m.coef[2] * (n - p) / 10 + m.coef[3] * n * (n - p) / 1000;
  assert.ok(Math.abs(W.risk(n, p) - 1 / (1 + Math.exp(-z))) < 1e-12);
  assert.ok(W.risk(95, 120) > W.risk(95, 105) && W.risk(95, 105) > W.risk(95, 95)); assert.deepEqual(W.GRID.risk, read('results/transport-extra.json').card.risk);
});
test('a low after a steady fall is caught by the falling alarm; an unrelated dip toward 70 is a false alert', () => {
  const g = Array(40).fill(120); g.splice(20, 6, 100, 84, 62, 60, 80, 110); const s = W.scan(rec(g));
  assert.equal(s.events, 1); assert.equal(s.fall.caught, 1); assert.equal(s.at80.caught, 0); assert.equal(s.at80.false, 0);
  const h = Array(40).fill(120); h.splice(20, 2, 95, 100); const q = W.scan(rec(h)); assert.equal(q.events, 0); assert.equal(q.fall.false, 0); h[20] = 94; assert.equal(W.scan(rec(h)).fall.false, 1);
});
test('missing data: no warning across a gap, and gaps never count as decision points', () => {
  assert.equal(W.now(rec([120, 110, NaN, 90])), null); assert.equal(W.now(rec([120, 90])).alert, true); assert.equal(W.now(rec([90, 65])).low, true);
  const g = Array(30).fill(110); g[12] = NaN; assert.equal(W.scan(rec(g)).points, 7 + 2); // slots 21-27 after the gap, 8-9 before it
});
test('clinic check refuses fewer than 20 long records and flags risks that are wrong', () => {
  const s = (lows, n = 1200) => ({ points: n, days: n / 96, lows, expected: 20, events: 5, at80: { caught: 3, false: 4 }, fall: { caught: 4, false: 3 } }), L = (n, f) => Array.from({ length: n }, (_, i) => s(f(i)));
  assert.equal(W.clinic(L(12, () => 20)).verdict, 'TooFew'); assert.equal(W.clinic(L(40, i => 18 + i % 5)).verdict, 'Holds'); assert.equal(W.clinic(L(40, i => 50 + i % 5)).verdict, 'Wrong'); assert.equal(W.clinic(L(24, i => (i % 6 ? 5 : 100))).verdict, 'Unclear');
});
test('demo data runs through the scan', () => { const s = W.scan(GS.simulate(14, 7)); assert.ok(s.points > 1000 && s.expected > 0); });
test('the latest reading always decides: under-range values, a missing previous reading and slot timing cannot hide a low', () => {
  const at = (g, step, k = 0) => g.map((v, i) => ({ t: (i * step + k) * 60000, g: v }));
  for (const k of [0, 5, 10]) assert.equal(W.now(at([110, 110, 110, 110, 75, 75, 66], 5, k)).low, true, `offset ${k}`); // used to read 75 at one offset
  assert.equal(W.now(at([100, 60, 35], 15)).now, 35); assert.equal(W.now(at([55], 5)).low, true); assert.equal(W.now([]), null);
  const n = W.now(at([120, 118, 112, 104, 95], 5)); assert.equal(n.now, 95); assert.equal(n.prev, 118);
  const g = Array(40).fill(120); g.splice(20, 4, 100, 84, 38, 37); assert.equal(W.scan(at(g, 15)).events, 1); // 38 and 37 used to be a gap
});
test('own past: only after a week and 288 points, moves the figure the right way, never the alert', () => {
  const day = f => { const r = rec([...Array.from({ length: 1000 }, (_, i) => f(i)), 110, 100, 90]), w = W.now(r); return [r, w, W.own(r, w)]; };
  const [, w, hi] = day(i => (i % 40 < 36 ? 110 + (i % 5) : [95, 82, 66, 60][i % 40 - 36])), [r, w2, lo] = day(i => 90 + (i % 7)), z = p => Math.log(p / (1 - p)), F = read('results/frozen-own-record.json');
  assert.equal(w.risk, w2.risk); assert.equal(w.alert, w2.alert); assert.ok(hi.lows > hi.expected && hi.risk > w.risk); assert.ok(lo.lows === 0 && lo.risk < w.risk);
  for (const o of [hi, lo]) assert.ok(Math.abs(z(o.risk) - (F.a + F.b * z(w.risk) + F.c * Math.log((o.lows + F.k) / (o.expected + F.k)))) < 1e-9);
  assert.equal(W.own(r.slice(-600), w2), null); assert.equal(W.own([...r.slice(0, 5), ...r.slice(-200)], w2), null); // six days; ten days with too few points
  const l = rec([...r.map(x => x.g), 65]); assert.equal(W.own(l, W.now(l)), null); // already low: no figure
  assert.equal(W.own([...r.map(x => ({ ...x, t: x.t - 60 * 864e5 })), ...r], w2).points, lo.points); // more than 42 days back is not used
});
