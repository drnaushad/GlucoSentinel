const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const f = p => path.join(__dirname, '..', p), read = p => fs.readFileSync(f(p), 'utf8'), sha = p => crypto.createHash('sha256').update(fs.readFileSync(f(p))).digest('hex');
test('registered plans are the files on OSF (osf.io/96wap)', () => {
  assert.equal(sha('docs/CONFIRMATION_PLAN.md'), '1fa056c6b16f3c7de9192b171eaafbeafcc4e681a070f0ca7d26b25b1c594b72');
  assert.equal(sha('docs/ANALYSIS_PLAN.md'), 'acef35c566ea76c060c324a44ee64a4d5d786d9c0b705a28b10510e6beff2004');
});
test('Stage 2 script is the one named in the update, or a logged change of it', () => assert.ok(read('docs/CONFIRMATION_UPDATE.md').includes(sha('scripts/confirm.py'))));
test('chances of confirmation in the update are the calculated ones', () => {
  const p = JSON.parse(read('results/confirmation-power.json')).confirmed, t = read('docs/CONFIRMATION_UPDATE.md');
  assert.ok(t.includes(`One-line rule | ${Math.round(100 * p.rule)}%`) && t.includes(`80 mg/dL | ${(100 * p.two).toFixed(1)}%`) && t.includes(`planned network | ${Math.round(100 * p.planned)}%`) && t.includes(`larger network | ${Math.round(100 * p.larger)}%`));
});
test('app and README report the registered results as they are in the results file, good and bad', () => {
  const J = JSON.parse(read('results/confirmation.json')), T = J.tests, html = read('app/index.html'), md = read('README.md');
  const p = x => (100 * x).toFixed(1).replace('-', '−'), n = x => Math.round(100 * x), m = o => o.meta, oe = Object.values(J.risks.two).map(r => r.est.toFixed(2)).sort();
  assert.deepEqual([T.rule.verdict, T.two.verdict, T.deep.planned, T.deep.larger], ['not confirmed', 'confirmed', 'not confirmed', 'not confirmed']);
  assert.ok(Object.values(J.risks.two).every(r => !r.within && r.ci[1] < 1));
  assert.equal(J.commit, '331580024d42b9b68d8de2620b8a7a4e37240d18');
  const g = m(T.two.gain), c = m(T.rule.caughtGain), f = m(T.rule.falseChange), a = m(T.deep.plannedMinusTwo), b = m(T.deep.largerMinusTwo), al = k => n(m(J.alarms[k].two).est), d = m(J.parts.below54.two);
  for (const s of [`${n(g.est)} points more (${n(g.ci[0])} to ${n(g.ci[1])})`, `${n(c.est)} points more lows (${n(c.ci[0])} to ${n(c.ci[1])})`, `(${p(a.ci[0])} to ${p(a.ci[1])})`, `(${p(b.ci[0])} to ${p(b.ci[1])})`,
    `Lows came ${oe[0]}, ${oe[1]}, ${oe[2]} and ${oe[3]} times`, `${al(75)} points over an alarm at {75}, ${al(85)} over {85}, ${al(90)} over {90} and ${al(100)} over {100}`, `${n(d.est)} points more than the {80} alarm (${n(d.ci[0])} to ${n(d.ci[1])})`,
    `caught ${n(m(J.alarms[80].caught).est)}% of lows with ${m(J.alarms[80].false24).est.toFixed(1)} false alerts`]) assert.ok(html.includes(s), s);
  assert.equal(html.split(`${oe[0]} to ${oe[3]} times as often`).length, 4);
  for (const s of [`+${p(g.est)} points (${p(g.ci[0])}–${p(g.ci[1])})`, `+${p(c.est)} points of lows caught (${p(c.ci[0])}–${p(c.ci[1])})`, `+${f.est.toFixed(2)} per 24 h`, `+${p(b.est)} (${p(b.ci[0])}–${p(b.ci[1])})`, `expected ${oe.join(', ')}`]) assert.ok(md.includes(s), s);
  const C = Object.values(J.cohorts), sum = k => C.reduce((t, x) => t + x[k], 0); assert.ok(html.includes(`${sum('people')} people with type 1 diabetes, ${sum('lows').toLocaleString('en-US')} lows`));
  assert.ok(!/still (has )?to be confirmed|still to come/i.test(html + md));
});
