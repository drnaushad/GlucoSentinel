const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const EV = require('../app/evidence.js'), MX = require('../app/mining.js');
const rec = (s, o = {}) => ({ pmid: '1', doi: '', title: 'Closed-loop insulin delivery versus sensor-augmented pump in type 1 diabetes', types: ['Randomized Controlled Trial'], year: '2024', journal: 'J', author: 'A', abstract: `<h4>Methods</h4>Adults with type 1 diabetes were randomly assigned to closed-loop or sensor-augmented pump therapy.<h4>Results</h4>${s}`, ...o });
const Q = { intervention: 'aid', outcome: 'tir', population: 't1d' }, eff = (s, o, q = Q) => MX.effect(rec(s, o), q);

test('extraction rules are the ones that were blind-tested', () => {
  const s = fs.readFileSync(path.join(__dirname, '../app/mining.js'), 'utf8'), sec = s.slice(s.indexOf('// ---------- Numbers in a sentence'), s.indexOf('// ---------- Random-effects summary'));
  assert.ok(crypto.createHash('sha256').update(sec).digest('hex').startsWith(require('../results/mining-benchmark.json').extractionRules), 'rules changed: run a new blind round on unseen questions, then update results/mining-benchmark.json and the accuracy text');
});
test('reads estimate, interval and sign', () => {
  const r = eff('Time in range was higher with closed-loop than sensor-augmented pump (mean difference 9.5 percentage points [95% CI 7.0 to 12.0]; P<0.001).');
  assert.deepEqual([r.est, r.lo, r.hi, r.status, r.measure], [9.5, 7, 12, 'Usable', 'MD']);
  const l = eff('HbA1c was lower with closed-loop than with sensor-augmented pump by 0.4% (95% CI 0.2% to 0.6%).', {}, { ...Q, outcome: 'hba1c' });
  assert.deepEqual([l.est, l.lo, l.hi], [-0.4, -0.6, -0.2]);
});
test('converts mmol/mol and hours a day', () => {
  const r = eff('The adjusted mean difference in HbA1c was -5.0 mmol/mol (95% CI -7.0 to -3.0) for closed-loop versus control.', {}, { ...Q, outcome: 'hba1c' });
  assert.ok(Math.abs(r.est + 0.457) < 0.001);
});
test('numbers that contradict each other are held', () => {
  assert.ok(eff('Time in range was higher with closed-loop than control (mean difference 9.9% [95% CI -17.3% to -2.5%]).').hold.includes('pointOutsideCI'));
  assert.ok(eff('Time in range was higher with closed-loop than control (mean difference 5.0% [95% CI -1.0% to 11.0%]; P=0.001).').hold.includes('pConflict'));
});
test('another outcome, a single arm or another comparison is never pooled', () => {
  assert.equal(eff('Time above range was lower with closed-loop than control (mean difference -9.0% [95% CI -12.0% to -6.0%]).'), null);
  assert.equal(eff('Time in range was 70% (95% CI 66 to 74) with closed-loop and 60% (95% CI 56 to 64) with control.').status, 'Held');
  assert.ok(eff('Time in range was higher (mean difference 6.0% [95% CI 2.0% to 9.0%]) than control.', { title: 'Faster aspart versus aspart in type 1 diabetes using closed-loop insulin delivery' }).hold.includes('contrast'));
  assert.ok(eff('Time in range was higher with closed-loop than control (mean difference 9.5% [95% CI 7.0% to 12.0%]).', { types: ['Randomized Controlled Trial', 'Retracted Publication'], retracted: true }).hold.includes('excluded'));
});
test('REML and Hartung-Knapp match metafor on the BCG vaccine trials', () => {
  const b = [[4, 119, 11, 128], [6, 300, 29, 274], [3, 228, 11, 209], [62, 13536, 248, 12619], [33, 5036, 47, 5761], [180, 1361, 372, 1079], [8, 2537, 10, 619], [505, 87886, 499, 87892], [29, 7470, 45, 7232], [17, 1699, 65, 1600], [186, 50448, 141, 27197], [5, 2493, 3, 2338], [27, 16886, 29, 17825]];
  const m = MX.meta(b.map(([a, c, d, e]) => Math.log(a / (a + c) / (d / (d + e)))), b.map(([a, c, d, e]) => 1 / a - 1 / (a + c) + 1 / d - 1 / (d + e)));
  for (const [v, w] of [[m.est, -0.7145], [m.tau2, 0.3132], [m.seWald, 0.1798], [m.se, 0.1808]]) assert.ok(Math.abs(v - w) < 1e-4);
  assert.ok(Math.abs(MX.tcrit(12) - 2.1788) < 1e-4);
});
test('only confirmed rows are combined, one per trial, three at least, kinds never mixed', () => {
  const row = (pmid, est, o = {}) => ({ pmid, year: '2020', measure: 'MD', est, lo: est - 1, hi: est + 1, status: 'Usable', human: 'Accepted', trialId: '', ...o });
  const R = [row('1', 5, { trialId: 'NCT00000001' }), row('2', 9, { trialId: 'NCT00000001', year: '2022' }), row('3', 6), row('4', 7, { human: 'NotReviewed' }), row('5', 0.8, { measure: 'RR', lo: 0.6, hi: 1.1 })];
  const P = MX.pool(R, { confirmed: true }), md = P.find(p => p.measure === 'MD');
  assert.equal(md.k, 2); assert.ok(md.call); assert.equal(P.length, 2);
  R[3].human = 'Accepted'; const p = MX.pool(R, { confirmed: true })[0]; assert.equal(p.k, 3); assert.ok(p.est > 5 && p.est < 7);
});
test('a failed source is reported, not shown as nothing found', async () => {
  const fetchFn = async u => (/clinicaltrials/.test(u) ? { ok: false, status: 503 } : { ok: true, json: async () => ({ hitCount: 0, resultList: { result: [] } }) });
  const m = await MX.mine(Q, { fetchFn }); assert.match(m.registry.error, /503/); assert.equal(m.rows.length, 0);
});
test('registry: only old, finished, silent trials that name the intervention', async () => {
  const st = (id, title, o = {}) => ({ hasResults: false, protocolSection: { identificationModule: { nctId: id, briefTitle: title }, statusModule: { overallStatus: 'COMPLETED', primaryCompletionDateStruct: { date: '2020-01' } }, designModule: { enrollmentInfo: { count: 50 } }, ...o } });
  const studies = [st('NCT1', 'Closed-loop insulin at home'), st('NCT2', 'Metformin HCl tablets'), { ...st('NCT3', 'Artificial pancreas camp'), hasResults: true }, st('NCT4', 'Closed-loop at school'), st('NCT5', 'Smart pen versus closed-loop (EBIACE-1)'), st('NCT6', 'Overnight artificial pancreas therapy among young adults')];
  const fetchFn = async u => ({ ok: true, json: async () => (/clinicaltrials/.test(u) ? { totalCount: 6, studies } : { hitCount: /NCT4|EBIACE/.test(u) ? 2 : 0, resultList: { result: /artificial/i.test(u) ? [{ title: 'Overnight artificial pancreas therapy among young adults: randomised trial' }] : [] } }) });
  const g = await MX.registry(Q, { fetchFn, now: new Date('2026-12-01') });
  assert.deepEqual([g.read, g.matched, g.due, g.silent.map(s => s.nct)], [6, 5, 5, ['NCT1']]);
});
