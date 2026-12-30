const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const f = p => path.join(__dirname, '..', p), read = p => fs.readFileSync(f(p), 'utf8');
test('Stage 5 plan gives the simulated chances, the early-notice results and the frozen model as they are', () => {
  const plan = read('docs/STAGE5_PLAN.md'), D = Object.values(JSON.parse(read('results/stage5-power.json')).designs), E = JSON.parse(read('results/depth-early.json')), p = x => (100 * x).toFixed(1), pc = x => `${Math.round(100 * x)}%`;
  ['All 19 cohorts', 'The eight later cohorts', 'All 19, only 15 people', 'All 19, only 20 days'].forEach((n, i) => assert.ok(plan.includes(`| ${n} | ${pc(D[i].passes)} | ${pc(D[i].noVerdict)} |`), n)); assert.ok(D.every(d => d.twoReadingsPass <= 0.015));
  const a = E.minus.notice30.ownBig.meta, b = E.stage4.minusEarly.notice30.ownBig; for (const v of [a, b]) assert.ok(plan.includes(`${p(v.est)} points`) && plan.includes(`${p(v.ci[0])} to ${p(v.ci[1])}`));
  assert.ok(plan.includes(crypto.createHash('sha256').update(fs.readFileSync(f('results/frozen-larger-gru.npz'))).digest('hex')));
});
test('Stage 5 plan names the exact code and models', () => { const rows = [...read('docs/STAGE5_PLAN.md').matchAll(/\| `([^`]+)` \| ([0-9a-f]{64}) \|/g)]; assert.strictEqual(rows.length, 11); for (const [, name, h] of rows) assert.strictEqual(crypto.createHash('sha256').update(fs.readFileSync(f(name))).digest('hex'), h, name); });
test('Stage 5 has not been run', () => assert.ok(!fs.existsSync(f('results/stage5.json')) && /written for public registration, not run/.test(read('docs/STAGE5_PLAN.md'))));
