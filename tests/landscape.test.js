const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), J = JSON.parse(fs.readFileSync(path.join(root, 'results/landscape.json'), 'utf8'));
require('../app/landscape.js'); const LS = globalThis.LANDSCAPE;
const st = J.papers.filter(r => !r.review), full = st.filter(r => r.fulltext);

test('the study map in the app holds the same papers and totals as the results file', () => {
  assert.deepEqual(LS.s, J.summary); assert.equal(LS.p.length, J.papers.length); assert.ok(LS.p.length >= 500);
  assert.equal(new Set(LS.p.map(r => r[0])).size, LS.p.length);
  for (const [k, c] of Object.entries({ external: 'e', calibration: 'c', benefit: 'b', subgroup: 's' })) {
    assert.equal(full.filter(r => r.flags[k]).length, J.summary.full[k]);
    assert.equal(LS.p.filter(r => r[7].includes('F') && !r[7].includes('R') && r[7].includes(c)).length, J.summary.full[k]);
    for (const t of Object.keys(J.summary.task)) assert.equal(LS.p.filter(r => r[6] === t && r[7].includes('F') && r[7].includes(c)).length, J.summary.task[t][k], `${t} ${k}`);
  }
});
test('every full-text yes keeps its sentence or says it was added by hand, and reviews carry no codes', () => {
  for (const r of full) for (const q of Object.values(r.flags)) assert.ok(q.length > 8 && q.length <= 240);
  for (const r of J.papers.filter(r => r.review)) assert.deepEqual(r.flags, {});
  assert.equal(st.filter(r => r.trial).length, J.summary.trials);
});
test('the study map stores no abstracts', () => { for (const r of LS.p) assert.ok(r.length === 8 && r[2].length < 400); });
