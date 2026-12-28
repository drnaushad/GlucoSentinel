const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const A = require('../app/audit.js'), f = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8'), near = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);
const open = (text, over) => { const t = A.table(text), m = { ...A.guess(t.head), ...over }; return { t, m, ...A.read(t, m) }; }, D = open(A.demo());
test('model check agrees with an independent calculation (scikit-learn, 1,000 resamples of people)', () => {
  const c = A.check(D.rows); near(c.oe.est, 0.76673, 1e-5); near(c.slope.est, 0.9567, 2e-4); near(c.auc.est, 0.76174, 1e-5); near(c.gain.est, 0.01856, 1e-5);
  for (const [k, lo, hi, e] of [['oe', 0.7071, 0.8266, 0.01], ['slope', 0.8565, 1.0656, 0.02], ['auc', 0.7376, 0.7866, 0.005], ['gain', 0.0139, 0.0232, 0.001]]) { near(c[k].ci[0], lo, e); near(c[k].ci[1], hi, e); }
  assert.equal(c.right, 'RunsHigh'); assert.equal(c.curve.reduce((s, b) => s + b.n, 0), c.rows);
  const p = c.benefit.find(b => b.t === 0.1); near(p.model - p.all, c.gain.est, 1e-12);
});
test('repeated rows of one person do not make the interval narrower', () => {
  const five = D.rows.flatMap(r => Array(5).fill(r)), w = c => c.oe.ci[1] - c.oe.ci[0], a = w(A.check(D.rows)); near(w(A.check(five)), a, a * 0.12); assert.ok(w(A.check(five.map((r, i) => ({ ...r, id: i })))) < a * 0.6);
});
test('right, too high, too low and too extreme are told apart', () => {
  const flat = (p, y) => Array.from({ length: 4000 }, (_, i) => ({ id: i, p: p(i), y: y(i), g: '' })), base = i => (i % 2 ? 0.1 : 0.4), hit = i => (i % 2 ? (i % 20 === 1 ? 1 : 0) : i % 10 < 4 ? 1 : 0);
  assert.equal(A.check(flat(base, hit)).right, 'Yes'); assert.equal(A.check(flat(i => base(i) * 2, hit)).right, 'High'); assert.equal(A.check(flat(i => base(i) / 2, hit)).right, 'Low');
  assert.equal(A.check(flat(i => (i % 2 ? 0.02 : 0.6), hit)).spread, 'Extreme'); assert.equal(A.check(flat(i => (i % 2 ? 0.2 : 0.3), hit)).spread, 'Timid');
  assert.equal(A.check(flat(() => 0.25, hit)).auc.est, 0.5); assert.ok(A.check(flat(i => (hit(i) ? 0.9 : 0.1), hit)).leak);
});
test('groups: the wrong one is found, a small one is named and not judged', () => {
  const G = A.byGroup(D.rows, 0.1); assert.deepEqual(G.filter(g => g.right === 'High').map(g => g.name), ['65 and over']); assert.equal(G.length, 3);
  const H = A.byGroup(D.rows.map(r => ({ ...r, g: +r.id.slice(4) <= 12 ? 'few' : 'many' })), 0.1); assert.equal(H.find(g => g.name === 'few').right, 'TooFew'); assert.deepEqual(A.byGroup(D.rows.map(r => ({ ...r, g: 'x' })), 0.1), []);
});
test('files are read as they come, and refused with a reason instead of guessed at', () => {
  const eu = A.demo().split('\n').map((l, i) => (i ? l.replace('.', '#').replace(/,/g, ';').replace('#', ',') : l.replace(/,/g, ';'))).join('\r\n'), E = open('\uFEFF' + eu); assert.deepEqual(E.rows, D.rows);
  assert.deepEqual(A.table('a,b\n"x, ""y""",2').rows, [['x, "y"', '2']]);
  const bad = (from, to, re, over) => { const r = open(A.demo().split('\n').map((l, i) => (i ? l.replace(from, to) : l)).join('\n'), over); assert.match(r.problem || '', re); };
  bad(/,0\.(\d\d)(\d\d),/, ',$1.$2,', /outside 0 to 1/); bad(/,([01]),/, ',$12,', /must be 0 or 1/); assert.match(open(A.demo(), { group: 1 }).problem, /at most 12/); assert.match(open(A.demo(), { y: 1 }).problem, /chosen twice/); assert.match(open(A.demo().split('\n').slice(0, 30).join('\n')).problem, /too few/); assert.match(open('hello').problem, /not a table/);
  const gap = open(A.demo().split('\n').map((l, i) => (i === 5 ? l.replace(/,0\.\d+,/, ',,') : i === 6 ? l.replace(/,([01]),/, ',NA,') : l)).join('\n')); assert.equal(gap.left, 2); assert.equal(gap.rows.length, D.rows.length - 2);
  assert.deepEqual(A.guess(['subject_id', 'predicted_outcome_probability', 'outcome', 'sex']), { id: 0, p: 1, y: 2, group: 3 });
});
test('the report holds totals only, says when data are invented, and names what it cannot show', () => {
  const r = A.report(A.check(D.rows), A.byGroup(D.rows, 0.1), { date: '2026-12-24', left: 0, group: 'age_group', demo: true }); assert.ok(!/demo\d/.test(r)); for (const s of ['SYNTHETIC DEMO', 'unseen by the model', 'needs a trial', '23a']) assert.ok(r.includes(s), s); assert.ok(!/undefined|NaN/.test(r));
});
test('trial table: every randomised trial of the study map, no other, and no treatment advice', () => {
  require('../app/trials.js'); const T = globalThis.TRIALS, J = JSON.parse(f('results/landscape.json')); assert.deepEqual(T.map(t => t.pmid).sort(), J.papers.filter(p => p.trial && !p.review).map(p => String(p.pmid)).sort());
  for (const t of T) { assert.ok(['better', 'same', 'open'].includes(t.call) && t.tool && t.who && t.vs && t.got && t.limit); assert.equal(t.year, J.papers.find(p => String(p.pmid) === t.pmid).year); assert.ok(!/death|sight|amputat|heart/i.test(t.end)); }
});
test('the correction that failed its own rule is reported and not offered', () => {
  const J = JSON.parse(f('results/correction.json')), M = Object.values(J.cohorts).map(c => c.main), pc = M.map(m => Math.round(100 * m.after.within)), html = f('app/index.html'); assert.equal(J.verdict.offer, false); assert.equal(J.plan, require('crypto').createHash('sha256').update(f('docs/CORRECTION_PLAN.md')).digest('hex'));
  const s = `${Math.min(...pc)}% to ${Math.max(...pc)}%`, n = `${Math.min(...M.map(m => m.learn))} to ${Math.max(...M.map(m => m.learn))}`; assert.equal(html.split(s).length, 3); assert.ok(html.includes(`${n} other people`) && html.includes(`${n} people to learn from`)); assert.ok(f('README.md').includes(s));
});
test('the own-record model is reported with its exploratory result, and the app uses the frozen constants', () => {
  const J = JSON.parse(f('results/own-record.json')), sha = p => require('crypto').createHash('sha256').update(fs.readFileSync(path.join(__dirname, '..', p))).digest('hex'), html = f('app/index.html'), md = f('README.md'), C = Object.values(J.set2.cohorts), two = k => C.map(c => c[k].oe.est.toFixed(2)), r = k => { const v = two(k).sort(); return `${v[0]}–${v[3]}`; };
  assert.equal(J.plan, sha('docs/OWN_RECORD_PLAN.md')); assert.deepEqual([J.rule, J.better], [{ 1: true, 2: true, 3: false }, false]);
  assert.ok(html.includes(`from ${r('two')} to ${r('own')} times as often`));
  for (const k of ['two', 'own']) { assert.ok(md.includes(two(k).join(' · '))); assert.ok(md.includes(J.set1.pooled[k].pi.map(x => x.toFixed(2)).join('–'))); } const p = x => (100 * x).toFixed(1).replace('-', '−');
  for (const s of ['set1', 'set2']) { const g = J[s].pooled.gain.meta; assert.ok(md.includes(`+${p(g.est)} (${p(g.ci[0])} to ${p(g.ci[1])})`)); }
  const F = JSON.parse(f('results/frozen-own-record.json')); assert.ok(f('docs/OWN_RECORD_CONFIRMATION.md').includes(sha('results/frozen-own-record.json'))); assert.deepEqual([F.k, F.a, F.b, F.c], [J.model.k, J.model.a, J.model.b, J.model.c]); const O = require('../app/warn.js').OWN; assert.deepEqual([O.k, O.a, O.b, O.c], [F.k, F.a, F.b, F.c]);
});
test('Stage 3: the plan names the exact models and script, and the app and README text match the result', () => {
  const sha = p => require('crypto').createHash('sha256').update(fs.readFileSync(path.join(__dirname, '..', p))).digest('hex'), plan = f('docs/OWN_RECORD_CONFIRMATION.md');
  for (const p of ['results/frozen-own-record.json', 'results/frozen-own-record-outside.json', 'scripts/own.py']) assert.ok(plan.includes(sha(p)), p); assert.ok(f('docs/STAGE3_HASHES.md').includes(sha('scripts/stage3.py')));
  const P = JSON.parse(f('results/stage3-power.json')); assert.ok(plan.includes(`test 3 in ${Math.round(100 * P.all15.lows)}%, all three in ${Math.round(100 * P.all15.all)}%`)); assert.equal(P.atLeast100People.all, 1);
  const J = JSON.parse(f('results/stage3.json')), html = f('app/index.html'), md = f('README.md'), C = Object.values(J.main.cohorts), oe = k => C.map(c => c[k].oe.est.toFixed(2)), r = k => { const v = oe(k).sort(); return `${v[0]}–${v[3]}`; }, pt = x => (x < 0 ? '−' : '+') + Math.abs(100 * x).toFixed(1), n = q => C.reduce((s, c) => s + c[q], 0).toLocaleString('en-US');
  assert.equal(J.plan, sha('docs/OWN_RECORD_CONFIRMATION.md')); assert.equal(J.registration, 'https://osf.io/mkwnj'); for (const v of ['main', 'outsideJaeb', 'loopPlusOne', 'withoutLoop']) assert.deepEqual(Object.values(J[v].verdicts), ['confirmed', 'confirmed', 'confirmed']);
  const share = k => Math.round(100 * C.reduce((s, c) => s + c[k].people.within2 * c[k].people.n, 0) / C.reduce((s, c) => s + c[k].people.n, 0)); assert.ok(html.includes(`Lows came ${r('own')} times as often as expected, against ${r('two')} without`)); assert.ok(html.includes(`for ${share('own')}% of people instead of ${share('two')}%`)); assert.ok(html.includes(`(${n('people')} people`));
  for (const k of ['two', 'own']) assert.ok(md.includes(oe(k).join(' | '))); assert.ok(md.includes(C.map(c => pt(c.gain.est)).join(' | '))); assert.ok(md.includes(C.map(c => `${Math.round(100 * c.two.people.within2)}% → ${Math.round(100 * c.own.people.within2)}%`).join(' | '))); assert.ok(md.includes(`${n('people')} people, ${n('lows')} lows`));
  const g = J.main.lowsCaughtChange.meta, a = J.main.average.reml; assert.ok(md.includes(`${pt(g.est)} (${pt(g.ci[0])} to ${(100 * g.ci[1]).toFixed(1)})`)); assert.ok(md.includes(`${a.est.toFixed(2)} (${a.ci.map(x => x.toFixed(2)).join('–')})`));
});
test('Stage 4: the plan, script and models are the registered ones, and the README gives the result as it fell', () => {
  const sha = p => require('crypto').createHash('sha256').update(fs.readFileSync(path.join(__dirname, '..', p))).digest('hex'), plan = f('docs/STAGE4_PLAN.md'), md = f('README.md'), J = JSON.parse(f('results/stage4.json')), m = J.main;
  for (const p of ['scripts/stage4.py', 'scripts/benchmark.py', 'scripts/stage3.py', 'results/frozen-larger-gru.npz']) assert.ok(plan.includes(sha(p)), p);
  assert.equal(J.plan, sha('docs/STAGE4_PLAN.md')); assert.equal(J.registration, 'https://osf.io/tbpy7'); assert.equal(J.verdict, 'not confirmed'); assert.deepEqual(m.verdicts, { warnings: false, average: true, people: true });
  for (const w of Object.values(J.without)) assert.deepEqual(w.verdicts, m.verdicts);
  const n = (x, k, d) => (x < 0 ? '−' : '') + Math.abs(k * x).toFixed(d), ci = (v, k, d) => `${n(v[0], k, d)} (${n(v[1], k, d)} to ${n(v[2], k, d)})`;
  assert.ok(md.includes(`+${ci(JSON.parse(f('results/stage4-digits.json')).main.gainOverLine, 100, 1)} | not passed`)); assert.ok(md.includes(`${ci(m.observedExpected, 1, 2)} | passed`)); assert.ok(md.includes(`${ci(m.spreadMinusTwo, 1, 2)} | passed`));
  assert.ok(md.includes(`${m.people} people, ${m.lows.toLocaleString('en-US')} lows`)); assert.ok(md.includes(`${Math.round(100 * m.shareOfPeople.ownBig.within080to125)}% of people within 0.80–1.25, against ${Math.round(100 * m.shareOfPeople.two.within080to125)}%`));
});
