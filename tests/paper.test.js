const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const { check } = require('../scripts/paper-check.js'), R = n => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'results', n), 'utf8'));

test('every number of the paper matches its result file, and the table is up to date', () => {
  const L = check(), md = fs.readFileSync(path.join(__dirname, '..', 'docs', 'PAPER_NUMBERS.md'), 'utf8');
  assert.deepEqual(L.filter(r => !r.ok), []);
  for (const r of L) assert.ok(md.includes(`| ${r.what} | ${r.paper} | ${r.now} |`), r.what);
});

test('the unrounded Stage 4 results are the registered ones', () => {
  const same = (a, b, at) => typeof a === 'number' ? assert.ok(Math.abs(a - b) <= 5.1e-5, at) : a && typeof a === 'object' ? (assert.deepEqual(Object.keys(a), Object.keys(b)), Object.keys(a).forEach(k => same(a[k], b[k], `${at}/${k}`))) : assert.equal(a, b, at);
  same(R('stage4-digits.json').main, R('stage4.json').main, '');
});

test('the description of the people covers exactly the people analysed', () => {
  const W = R('who.json').cohorts, of = s => Object.values(W).filter(c => c.stage === s).reduce((t, c) => t + c.people, 0), sum = o => Object.values(o).reduce((t, c) => t + c.people, 0);
  assert.equal(Object.keys(W).length, 24); assert.equal(of(1), 1702); assert.equal(of(2), sum(R('confirmation.json').cohorts)); assert.equal(of(3), sum(R('stage3.json').main.cohorts)); assert.equal(of(4), R('stage4.json').main.people); assert.equal(of(5), R('stage5.json').people);
  for (const [k, c] of Object.entries({ ...R('confirmation.json').cohorts, ...R('stage3.json').main.cohorts })) assert.equal(W[k].people, c.people, k);
  for (const c of Object.values(W)) for (const x of [c.female, c.whiteNonHispanic]) assert.ok(x === null || (x.known > 0 && x.known <= c.people && x.n <= x.known));
});
