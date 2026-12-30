const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const f = p => path.join(__dirname, '..', p), read = p => fs.readFileSync(f(p), 'utf8');
test('Stage 5 plan gives the simulated chances, the early-notice results and the frozen model as they are', () => {
  const plan = read('docs/STAGE5_PLAN.md'), D = Object.values(JSON.parse(read('results/stage5-power.json')).designs), E = JSON.parse(read('results/depth-early.json')), p = x => (100 * x).toFixed(1), pc = x => `${Math.round(100 * x)}%`;
  ['All 19 cohorts', 'The eight later cohorts', 'All 19, only 15 people', 'All 19, only 20 days'].forEach((n, i) => assert.ok(plan.includes(`| ${n} | ${pc(D[i].passes)} | ${pc(D[i].noVerdict)} |`), n)); assert.ok(D.every(d => d.twoReadingsPass <= 0.015));
  const a = E.minus.notice30.ownBig.meta, b = E.stage4.minusEarly.notice30.ownBig; for (const v of [a, b]) assert.ok(plan.includes(`${p(v.est)} points`) && plan.includes(`${p(v.ci[0])} to ${p(v.ci[1])}`));
  assert.ok(plan.includes(crypto.createHash('sha256').update(fs.readFileSync(f('results/frozen-larger-gru.npz'))).digest('hex')));
});
test('Stage 5 plan names the exact code and models', () => { const rows = [...read('docs/STAGE5_PLAN.md').matchAll(/\| `([^`]+)` \| ([0-9a-f]{64}) \|/g)]; assert.strictEqual(rows.length, 11); for (const [, name, h] of rows) assert.strictEqual(crypto.createHash('sha256').update(fs.readFileSync(f(name))).digest('hex'), h, name); });
test('Stage 5 ran once on the registered plan, and the texts give its result with its limits', () => {
  const R = JSON.parse(read('results/stage5.json')), K = JSON.parse(read('results/stage5-checks.json')), U = K.unrounded, n = x => (100 * x).toFixed(1).replace('-', '−'), iv = v => `${n(v[0])} (${n(v[1])} to ${n(v[2])})`, readme = read('README.md'), app = read('app/index.html');
  assert.strictEqual(R.registration, 'https://osf.io/ksf3q'); assert.strictEqual(R.plan, crypto.createHash('sha256').update(fs.readFileSync(f('docs/STAGE5_PLAN.md'))).digest('hex')); assert.deepStrictEqual(R.layout, JSON.parse(read('results/stage5-layout.json')));
  assert.ok(R.verdict === 'confirmed' && R.people === 21 && R.lows === 367 && R.gain[0] >= 0.05 && R.gain[1] > 0); U.gain.forEach((x, j) => assert.ok(Math.abs(x - R.gain[j]) < 6e-5));
  const g = `${n(U.gain[1])} to ${n(U.gain[2])}`; assert.ok(readme.includes(`${n(U.gain[0])} points more (95% CI ${g};`) && app.includes(`${n(U.gain[0])} points more (${g})`)); assert.ok(readme.includes(`gained ${iv(U.networkAlone)}`) && readme.includes(`model ${iv(U.two)}`));
  const p = [U.flagged.ownBig[0], U.flagged.trendEarly[0]].map(x => Math.round(100 * x)); assert.ok(app.includes(`${p[0]}% against ${p[1]}%`) && readme.includes(`flagged ${p[0]}% of lows`));
  const pass = K.withoutEachPerson.filter(v => v[0] >= 0.05 && v[1] > 0).length; assert.ok(readme.includes(`${pass} of 21 versions would still have passed`)); assert.ok(K.otherSeeds.length === 20 && K.otherSeeds.every(v => v[0] > 0));
});
