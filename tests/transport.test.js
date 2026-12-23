const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..'), J = JSON.parse(fs.readFileSync(path.join(root, 'results/transport.json')));
test('transport results come from the locked analysis plan', () => {
  const plan = fs.readFileSync(path.join(root, 'docs/ANALYSIS_PLAN.md'), 'utf8').split('## Deviations')[0];
  assert.equal(crypto.createHash('sha256').update(plan).digest('hex'), J.plan);
});
test('transport results hold aggregates only, no patient identifiers', () => {
  const s = JSON.stringify(J); assert.ok(!/\d+(\.0)?_(CITY|RBG|WISDM|SENCE|PEDAP|DLCP3|SHD|RT-CGM)/.test(s)); assert.ok(s.length < 400000);
});
test('robustness results: all planned checks reported, app text matches', () => {
  const R = JSON.parse(fs.readFileSync(path.join(root, 'results/robustness.json'))), html = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8').replace(/\{(\d+)\}/g, '$1');
  for (const k of ['alarm75', 'alarm80', 'alarm85', 'alarm90', 'alarm100', 'line15', 'line30']) assert.ok(R.comparator[k].two.ci.length === 2);
  for (const k of ['blinded', 'larger', 'noSharedPeople', 'abroad']) assert.ok(R[k]);
  const p = k => Math.round(100 * R.comparator[k].two.est);
  assert.ok(html.includes(`caught ${p('alarm75')} points more lows than an alarm at 75, ${p('alarm80')} more than one at 80, ${p('alarm90')} more than one at 90 and ${p('alarm100')} more than one at 100`));
  assert.ok(html.includes(`it caught ${Math.round(100 * R.larger.minusTwo.est)} points more lows than the two-number risk`));
});
test('larger network is the one named in the confirmation plan', () => {
  const h = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'results/frozen-larger-gru.npz'))).digest('hex');
  assert.ok(fs.readFileSync(path.join(root, 'docs/CONFIRMATION_PLAN.md'), 'utf8').includes(h));
});
test('no result file holds personal details or readings of a participant', () => {
  const bad = []; (function walk(o, p) { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (/^(age|sex|race|ethnicity|hba1c|glucose|dob|name)$/i.test(k) && p.includes('rows')) bad.push(p + k); walk(v, `${p}${k}.`); } })(Object.fromEntries(fs.readdirSync(path.join(root, 'results')).filter(f => f.endsWith('.json') && !/benchmark/.test(f)).map(f => [f, JSON.parse(fs.readFileSync(path.join(root, 'results', f)))])), '');
  assert.deepEqual(bad.slice(0, 3), []);
});
