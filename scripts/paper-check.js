// Every number in the results of the paper, recomputed from results/*.json. Usage: node scripts/paper-check.js [docs/PAPER_NUMBERS.md]
const fs = require('fs'), path = require('path');
const J = n => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'results', n + '.json'), 'utf8')), memo = {}, R = n => memo[n] ||= J(n);
const f = (x, d) => { const s = x.toFixed(d); return (Number(s) === 0 ? s.replace('-', '') : s).replace('-', '−'); };
const pt = x => f(100 * x, 1), pc = x => f(100 * x, 0) + '%', oe = x => f(x, 2), N = x => x.toLocaleString('en-US');
const ci = (e, c, g = pt) => `${g(e)} (${g(c[0])} to ${g(c[1])})`, M = (m, g) => ci(m.est, m.ci, g), A = (a, g) => ci(a[0], a.slice(1), g), PI = m => `${pt(m.pi[0])} to ${pt(m.pi[1])}`, neg = m => ({ est: -m.est, ci: [-m.ci[1], -m.ci[0]] });
const sum = (o, g) => Object.values(o).reduce((t, x) => t + g(x), 0), range = (L, g) => { const s = [...L].sort((a, b) => a - b); return `${g(s[0])} to ${g(s.at(-1))}`; };
const tr = () => R('transport'), co = () => R('confirmation'), s3 = () => R('stage3').main, s4 = () => R('stage4-digits').main, s5 = () => R('stage5'), u5 = () => R('stage5-checks').unrounded, k5 = () => R('stage5-checks').withoutEachPerson, bm = () => R('benchmark').pooled['all19|day8'].minus, de = () => R('depth-early'), dp = () => R('depth'), rv = () => Object.values(R('review').studies);
const line = m => bm()[m + '|lineTuned'].caught80.meta, inc = () => tr().pooledCohorts, people = (a, k) => rv().reduce((t, s) => t + Math.round(s[a][k] * s[a].people), 0) / rv().reduce((t, s) => t + s[a].people, 0);
const week1 = new Set(['AZT1D', 'T1D-UOM', 'BrisT1D', 'MealTime']), wk = q => Object.entries(R('depth-week1')).filter(([k, v]) => q(k, v)).map(([, v]) => v.median);

const known = k => { const L = Object.values(R('who').cohorts).map(c => c[k]).filter(Boolean), n = L.reduce((t, x) => t + x.known, 0); return `${pc(L.reduce((t, x) => t + x.n, 0) / n)} of ${N(n)}`; };
// [section, what, text as printed in the paper, file, value]
const rows = [
  ['Cohorts', 'People in all 24 cohorts', '3,256', 'transport, confirmation, stage3, stage4, stage5', () => N(inc().reduce((t, k) => t + tr().flow[k].kept, 0) + sum(co().cohorts, c => c.people) + sum(s3().cohorts, c => c.people) + s4().people + s5().people)],
  ['Cohorts', 'Stage 1 people, lows', '1,702; 34,401', 'transport', () => `${N(inc().reduce((t, k) => t + tr().flow[k].kept, 0))}; ${N(inc().reduce((t, k) => t + tr().cohorts[k].events, 0))}`],
  ['Cohorts', 'Stage 2 people, lows', '90; 1,790', 'confirmation', () => `${sum(co().cohorts, c => c.people)}; ${N(sum(co().cohorts, c => c.lows))}`],
  ['Cohorts', 'Stage 3 people, lows', '1,386; 28,426', 'stage3', () => `${N(sum(s3().cohorts, c => c.people))}; ${N(sum(s3().cohorts, c => c.lows))}`],
  ['Cohorts', 'Stage 4 people, lows', '57; 1,358', 'stage4', () => `${s4().people}; ${N(s4().lows)}`],
  ['Cohorts', 'Stage 5 people, lows', '21; 367', 'stage5', () => `${s5().people}; ${s5().lows}`],
  ['Cohorts', 'Women, where sex is recorded', '52% of 2,670', 'who', () => known('female')],
  ['Cohorts', 'Non-Hispanic White, where recorded', '86% of 2,997', 'who', () => known('whiteNonHispanic')],
  ['Cohorts', 'Age range, 11 development cohorts', '2 to 86', 'who', () => { const L = Object.values(R('who').cohorts).filter(c => c.stage === 1).map(c => c.age.range); return `${Math.min(...L.map(x => x[0]))} to ${Math.max(...L.map(x => x[1]))}`; }],
  ['Fixed alarm', 'Logistic regression over the 80 mg/dL alarm', '15.2 (13.0 to 17.4)', 'transport', () => M(tr().gain.logistic)],
  ['Fixed alarm', 'Gradient boosting', '15.4 (12.7 to 18.1)', 'transport', () => M(tr().gain.boosting)],
  ['Fixed alarm', 'Recurrent network', '15.9 (13.3 to 18.4)', 'transport', () => M(tr().gain.gru)],
  ['Fixed alarm', 'Two readings, Stage 1', '16.0 (13.3 to 18.6)', 'transport-extra', () => { const t = R('transport-extra').pooled.twoNumber.all; return ci(t.gain, t.ci); }],
  ['Fixed alarm', 'Two readings, registered test 1', '14.8 (12.1 to 17.6)', 'confirmation', () => M(co().tests.two.gain.meta)],
  ['Fixed alarm', 'Against alarms at 85, 90 and 100', '9.5, 6.9, 1.8', 'confirmation', () => [85, 90, 100].map(k => pt(co().alarms[k].two.meta.est)).join(', ')],
  ['Trend alert', 'Lows in the benchmark', '56,913', 'benchmark', () => N(R('benchmark').pooled['all19|day8'].lows)],
  ['Trend alert', 'Trend alert over the fixed alarm', '17.0 (15.3 to 18.8)', 'benchmark', () => M(neg(line('alarm80')))],
  ['Trend alert', 'Four 15-minute models minus trend alert', '−1.0 to 0.2', 'benchmark', () => range(['two', 'logistic', 'boosting', 'gru'].map(k => line(k).est), pt)],
  ['Trend alert', 'Boosted trees, 5-minute readings', '3.3 (2.1 to 4.5)', 'benchmark', () => M(line('boost5'))],
  ['Trend alert', 'Larger network', '4.6 (3.2 to 5.9)', 'benchmark', () => M(line('big'))],
  ['Trend alert', 'Larger network with own record', '5.2 (3.6 to 6.7)', 'benchmark', () => M(line('ownBig'))],
  ['Trend alert', 'Same, expected in a new cohort (95%)', '−1.2 to 11.6', 'benchmark', () => PI(line('ownBig'))],
  ['Registered test 3', 'Gain over the trend alert (5 needed: not confirmed)', '3.3 (1.9 to 4.7)', 'stage4-digits', () => A(s4().gainOverLine)],
  ['Registered test 3', 'Lows caught, network with own record and trend alert', '92.7%, 89.4%', 'stage4-digits', () => `${f(100 * s4().caught.ownBig[0], 1)}%, ${f(100 * s4().caught.lineTuned[0], 1)}%`],
  ['Registered test 3', 'False alerts per 24 hours', '1.1', 'stage4', () => f(s4().falseAlerts, 1)],
  ['Registered test 3', 'Two readings minus trend alert', '0.0 (−0.3 to 0.7)', 'stage4-digits', () => A(s4().twoMinusLine)],
  ['Registered test 3', 'Observed/expected', '0.97 (0.94 to 1.00)', 'stage4', () => A(s4().observedExpected, oe)],
  ['Registered test 3', 'Spread between people, minus two readings', '−0.17 (−0.25 to −0.08)', 'stage4', () => A(s4().spreadMinusTwo, oe)],
  ['Registered test 1', 'One-line rule, lows caught (not confirmed)', '13.6 (10.4 to 16.7)', 'confirmation', () => M(co().tests.rule.caughtGain.meta)],
  ['Registered test 1', 'One-line rule, false alerts per 24 hours', '0.06 (−0.05 to 0.17)', 'confirmation', () => M(co().tests.rule.falseChange.meta, oe)],
  ['Registered test 1', 'Recurrent network minus two readings', '1.0 (−3.1 to 5.1)', 'confirmation', () => M(co().tests.deep.plannedMinusTwo.meta)],
  ['Registered test 1', 'Larger network minus two readings', '4.4 (2.4 to 6.5)', 'confirmation', () => M(co().tests.deep.largerMinusTwo.meta)],
  ['Registered test 2', 'Observed/expected with own record', '0.96 (0.91 to 1.00)', 'stage3', () => M(s3().average.reml, oe)],
  ['Registered test 2', 'Spread between people', '−0.19 (−0.25 to −0.13)', 'stage3', () => M(s3().spreadChange.meta, oe)],
  ['Registered test 2', 'Lows caught', '0.3 (−1.3 to 1.8)', 'stage3', () => M(s3().lowsCaughtChange.meta)],
  ['Registered test 2', 'Observed/expected by study, before and after', '0.78 to 0.89; 0.93 to 0.99', 'stage3', () => ['two', 'own'].map(k => range(Object.values(s3().cohorts).map(c => c[k].oe.est), oe)).join('; ')],
  ['Registered test 2', 'People within half to double, before and after', '81%, 97%', 'review', () => `${pc(people('two', 'within2'))}, ${pc(people('own', 'within2'))}`],
  ['Registered test 2', 'People within 0.80 to 1.25, before and after', '40%, 73%', 'review', () => `${pc(people('two', 'within125'))}, ${pc(people('own', 'within125'))}`],
  ['Registered test 2', 'Lows seen when the risk said 60% or more', '44% to 59%', 'review', () => range(rv().map(s => s.own.bands.at(-1).observed), pc)],
  ['Registered test 2', 'Lows that could not be judged', '28%', 'review', () => pc(1 - rv().reduce((t, s) => t + s.lows.afterWeek1, 0) / rv().reduce((t, s) => t + s.lows.all, 0))],
  ['Registered test 4', 'Gain in lows flagged at least 30 minutes ahead (5 needed: confirmed)', '6.0 (0.4 to 12.9)', 'stage5-checks', () => A(u5().gain)],
  ['Registered test 4', 'Flagged that early: network with own record, trend alert', '43%, 37%', 'stage5-checks', () => `${pc(u5().flagged.ownBig[0])}, ${pc(u5().flagged.trendEarly[0])}`],
  ['Registered test 4', 'Network without the own record', '2.4 (−3.2 to 8.8)', 'stage5-checks', () => A(u5().networkAlone)],
  ['Registered test 4', 'Two readings', '−2.2 (−5.7 to 2.0)', 'stage5-checks', () => A(u5().two)],
  ['Registered test 4', 'Observed/expected: network with own record, two readings', '1.00 (0.93 to 1.06); 0.80 (0.67 to 0.92)', 'stage5', () => ['ownBig', 'two'].map(k => A(s5().describedOnly.oe[k], oe)).join('; ')],
  ['Registered test 4', 'Gain with one person left out; versions that would pass', '4.9 to 8.1; 10 of 21', 'stage5-checks', () => `${range(k5().map(v => v[0]), pt)}; ${k5().filter(v => v[0] >= .05 && v[1] > 0).length} of ${k5().length}`],
  ['Early notice', 'Flagged at least 30 minutes ahead: trend alert, network', '34%, 47%', 'depth-early', () => `${pc(de().caught.notice30.trendEarly.meta.est)}, ${pc(de().caught.notice30.ownBig.meta.est)}`],
  ['Early notice', 'Gain, 19 cohorts', '12.5 (11.4 to 13.6)', 'depth-early', () => M(de().minus.notice30.ownBig.meta)],
  ['Early notice', 'Same, expected in a new cohort (95%)', '9.1 to 15.9', 'depth-early', () => PI(de().minus.notice30.ownBig.meta)],
  ['Early notice', 'Cohorts with a gain above 0', '19', 'depth-early', () => String(Object.values(de().byCohort).filter(c => c.ownBig.est > 0).length)],
  ['Early notice', 'Gain, four Stage 4 datasets', '13.2 (9.4 to 17.1)', 'depth-early', () => M(de().stage4.minusEarly.notice30.ownBig)],
  ['Early notice', 'Two readings', '−0.3 (−1.0 to 0.4)', 'depth-early', () => M(de().minus.notice30.two.meta)],
  ['Early notice', 'Lows below 54 mg/dL', '6.9 (5.1 to 8.6)', 'depth', () => M(dp().kinds.below54.minus.ownBig.meta)],
  ['Early notice', 'Lows at night', '2.8 (1.0 to 4.6)', 'depth', () => M(dp().kinds.night.minus.ownBig.meta)],
  ['Early notice', 'Smallest and largest gain by group', '3.3 to 10.8', 'depth', () => range(Object.values(dp().groups).map(g => g.minus.ownBig.est), pt)],
  ['Risk figures', 'Stage 1 observed/expected, logistic regression', '0.99 (0.92 to 1.07)', 'transport', () => M(tr().pooled.logistic.oe, oe)],
  ['Risk figures', 'Same, expected in a new cohort (95%)', '0.76 to 1.28', 'transport', () => tr().pooled.logistic.oe.pi.map(oe).join(' to ')],
  ['Risk figures', 'Two readings in the four Stage 2 cohorts', '0.62, 0.65, 0.70, 0.73', 'confirmation', () => Object.values(co().risks.two).map(r => oe(r.est)).sort().join(', ')],
  ['Risk figures', 'Both networks there', '0.63 to 0.77', 'confirmation', () => range(['gru', 'big'].flatMap(k => Object.values(co().risks[k]).map(r => r.est)), oe)],
  ['Risk figures', 'Type 2 diabetes', '0.38 (0.30 to 0.45)', 'transport', () => { const o = tr().cohorts.ShanghaiT2D.arms.logistic.oe; return Array.isArray(o) ? ci(o[0], Array.isArray(o[1]) ? o[1] : o.slice(1), oe) : M(o, oe); }],
  ['Risk figures', 'First-week time below 70, Stage 2 and Stage 1', '0.8% to 2.0%; 2.4% to 7.9%', 'depth-week1', () => [wk(k => week1.has(k)), wk((k, v) => v.stage === 1)].map(L => range(L, x => f(100 * x, 1) + '%')).join('; ')],
  ['Risk figures', 'Cohorts within limits: none, first week', '13, 18', 'depth', () => `${dp().why.heldOut.none.within}, ${dp().why.heldOut.firstWeek.within}`],
  ['Risk figures', 'Basal stopped against running', '1.03 (0.88 to 1.20)', 'depth', () => M(dp().insulin.pooled.meta, oe)],
  ['Controls', 'Model scored on shuffled outcomes, AUROC', '0.50 (0.49 to 0.52)', 'benchmark-shuffle', () => { const s = R('benchmark-shuffle').testedOnShuffled; return ci(s.mean, s.middle95, oe); }],
  ['Controls', 'Models trained on shuffled outcomes, AUROC', '0.51 (0.05 to 0.95)', 'benchmark-shuffle', () => { const s = R('benchmark-shuffle').trainedOnShuffled; return ci(s.mean, s.middle95, oe); }],
  ['Controls', 'Repeated pairs inside cohorts, cohorts, copies between cohorts', '14, 5, 0', 'benchmark-copies', () => { const c = R('benchmark-copies'); return `${sum(c.within, x => x)}, ${Object.keys(c.within).length}, ${c.acrossCohorts}`; }],
  ['Controls', 'Chance of passing planned for registered test 4', '76%', 'stage5-power', () => pc(R('stage5-power').designs['21 people, 5 weeks'].passes)],
  ['Controls', 'Chance of passing planned for registered test 3', '84%', 'stage4-power', () => pc(R('stage4-power').designs['all four sets'].allThree)],
];
const check = () => rows.map(([section, what, paper, file, get]) => { let now; try { now = get(); } catch (e) { now = 'ERROR ' + e.message; } return { section, what, paper, file, now, ok: now === paper }; });
module.exports = { check };
if (require.main === module) {
  const L = check(), bad = L.filter(r => !r.ok); for (const r of bad) console.log(`DIFFERENT  ${r.what}: paper ${r.paper}, file ${r.now} (${r.file})`); console.log(`${L.length - bad.length} of ${L.length} match`);
  if (process.argv[2]) fs.writeFileSync(process.argv[2], `# Numbers in the paper and where they come from\n\nMade by \`node scripts/paper-check.js docs/PAPER_NUMBERS.md\`; do not edit by hand. Gains are percentage points of lows caught, at equal false alerts, with 95% confidence intervals unless stated.\n\n| Part | Number | In the paper | Recomputed | Source in \`results/\` |\n| --- | --- | --- | --- | --- |\n${L.map(r => `| ${r.section} | ${r.what} | ${r.paper} | ${r.now} | ${r.file.split(', ').map(x => x + '.json').join(', ')} |`).join('\n')}\n`);
  process.exitCode = bad.length ? 1 : 0;
}
