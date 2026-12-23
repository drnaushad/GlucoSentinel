const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const EV = require('../app/evidence.js'), GS = require('../app/core.js');
const Q = { intervention: 'cgm', outcome: 'hypo', population: 't1d' };
const rec = (abstract, o = {}) => ({ pmid: '1', doi: '', title: 'Continuous glucose monitoring in adults with type 1 diabetes', types: ['Randomized Controlled Trial'], abstract, year: '2026', author: 'A', journal: 'J', ...o });
const R = s => `<h4>Methods</h4>Adults with type 1 diabetes were randomized.<h4>Results</h4>${s}`;
const cur = (s, o, q = Q) => EV.curate(rec(R(s), o), q);

test('accepts a clear between-group finding and quotes it exactly', () => {
  const r = cur('Compared with fingersticks, CGM reduced time in hypoglycemia (P < 0.05) at values > 10 weeks.');
  assert.equal(r.status, 'ExplicitOnly'); assert.equal(r.effect, 'favours');
  assert.ok(r.quote.includes('P < 0.05) at values > 10'), 'text between < and > must survive');
});
test('verbatim gate: a paraphrase from a language model is refused', () => {
  const a = rec(R('CGM reduced time in hypoglycemia compared with fingersticks.'));
  const r = EV.curate(a, Q, 'CGM strongly reduced dangerous hypoglycemia in all patients compared with fingersticks.');
  assert.equal(r.status, 'Insufficient'); assert.ok(r.gates.includes('notVerbatim'));
});
test('negated effects are never read as benefit', () => {
  for (const s of ['CGM did not show a beneficial effect on hypoglycemia versus control.', 'CGM was not more effective than control at reducing hypoglycemia.', 'CGM did not reduce hypoglycemia compared with control.'])
    assert.equal(cur(s).effect, 'no difference', s);
  const q = { intervention: 'intensive', outcome: 'mortality', population: 't2d' };
  const accord = EV.curate(rec('<h4>Conclusions</h4>As compared with standard therapy, the use of intensive therapy increased mortality and did not significantly reduce major cardiovascular events.', { title: 'Effects of intensive glucose lowering in type 2 diabetes' }), q);
  assert.equal(accord.effect, 'against'); assert.equal(accord.status, 'ExplicitOnly');
});
test('gates: retraction, within-group change, wide interval, comparator, wrong population, animals', () => {
  assert.ok(cur('CGM reduced hypoglycemia versus control in all adults.', { retracted: true }).gates.includes('retracted'));
  assert.ok(cur('Time in hypoglycemia decreased from 6.1% to 3.2% for CGM and from 6.0% to 3.3% for fingersticks, with no difference in change between arms.').status !== 'ExplicitOnly');
  assert.ok(cur('CGM lowered hypoglycemia versus control (rate ratio 0.80, 95% CI 0.50 to 1.30).').gates.includes('imprecise'));
  assert.ok(cur('The new pump reduced hypoglycemia compared with CGM alone in this trial.').gates.includes('comparator'));
  assert.ok(cur('CGM reduced hypoglycemia versus control in all adults.', { title: 'Continuous glucose monitoring in gestational diabetes', abstract: '<h4>Results</h4>CGM reduced hypoglycemia versus control in gestational diabetes.' }).gates.includes('population'));
  assert.equal(cur('CGM reduced hypoglycemia versus control in all animals.', { title: 'Continuous glucose monitoring in mice with type 1 diabetes' }).status, 'Insufficient');
});
test('verdict: one vote per registered trial, conflict shown, only accepted rows are confirmed', () => {
  const row = (pmid, trialId, effect, o = {}) => ({ pmid, trialId, effect, status: 'ExplicitOnly', design: 'trial', human: 'NotReviewed', ...o });
  const rows = [row('1', 'NCT1', 'against'), row('2', 'NCT1', 'against'), row('3', 'NCT2', 'favours'), row('4', '', 'favours', { status: 'RequiresReview' })];
  const v = EV.verdict(rows); assert.equal(v.nTrials, 2); assert.equal(v.call, 'conflicting');
  assert.equal(EV.verdict(rows, { confirmed: true }).call, 'no call');
  rows[3].human = 'Accepted'; rows[2].human = 'Accepted'; assert.equal(EV.verdict(rows, { confirmed: true }).call, 'favours');
});
test('CSV export neutralises spreadsheet formulas', () => assert.ok(EV.toCSV([{ title: '=HYPERLINK("x")' }]).includes(`"'=HYPERLINK(""x"")"`)));
test('shipped rules are the rules that were blind-tested', async () => {
  const h = await EV.sha256(fs.readFileSync(path.join(__dirname, '../app/evidence.js'), 'utf8')), b = JSON.parse(fs.readFileSync(path.join(__dirname, '../results/evidence-benchmark.json')));
  assert.equal(h.slice(0, 12), b.rounds[2].rules, 'evidence.js changed: run a new blind round, then update results/evidence-benchmark.json and the accuracy shown in the app');
});
test('patterns: probability, tiers, and missing data is never "not seen"', () => {
  assert.ok(Math.abs(GS.probRate(0, 0, 0.2) - 0.7048) < 1e-3); // Beta(½,½): 1 − (2/π)·asin(√0.2)
  assert.ok(GS.probRate(5, 14, 0.2) > 0.9 && GS.probRate(3, 14, 0.2) < 0.9);
  const mk = (days, skipNight) => { const o = [], t0 = new Date(2026, 0, 1).getTime(); for (let i = 0; i < days * 96; i++) { const h = (i % 96) / 4; if (skipNight && h < 6) continue; o.push({ t: t0 + i * 9e5, g: h >= 14 && h < 15 ? 60 : 120 }); } return o; };
  const b = GS.brief(mk(14)), f = (b, k, p) => b.patterns.find(x => x.kind === k && x.part === p);
  assert.equal(f(b, 'low', 'afternoon').tier, 'Confirmed'); assert.equal(f(b, 'low', 'night').tier, 'NotSeen');
  assert.equal(f(GS.brief(mk(14, true)), 'low', 'night').tier, 'Insufficient');
  assert.equal(f(GS.brief(mk(8)), 'low', 'afternoon').tier, 'Review'); // under 14 days: capped
  assert.ok(b.patterns.every(p => !GS.safetyFlags(p.question).length));
});
