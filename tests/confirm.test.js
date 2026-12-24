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
