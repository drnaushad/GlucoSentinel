#!/usr/bin/env node
/* External validation on ShanghaiT1DM / ShanghaiT2DM (Zhao et al., Sci Data 2023; CC BY 4.0). 15-min CGM.
   Prepare: python3 -P scripts/shanghai-to-csv.py <unzipped figshare dir> data/shanghai
   Usage:   node scripts/shanghai.js data/shanghai [--alpha 0.1] [--folds 5] [--stability 10] [--out results/shanghai.json]

   Every arm is scored on the SAME calibration (60–80%) and test (last 20%) windows of each record:
     persistence · ridge / mlp / ensemble (personal) · ridge-pooled (other patients + own) ·
     mlp-pop (population network, no personal training; own data only calibrates) · mlp-ft (population network fine-tuned).
   Leakage control: CGM-only features (no insulin/meal/CBG, recorded around events); patient-grouped K-fold, so no
   patient's other records are ever in their pool; patient ID is never a feature; a tripwire flags AP or sens&spec > 0.99. */
const fs = require('fs'), path = require('path'), GS = require('../app/core.js');
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
const dir = a.find((x, i) => !x.startsWith('--') && !(a[i - 1] || '').startsWith('--'));
if (!dir) { console.error('Usage: node scripts/shanghai.js <csv dir> [--alpha 0.1] [--folds 5] [--stability 10] [--out file.json]'); process.exit(2); }
const alpha = +opt('--alpha', 0.1), K = +opt('--folds', 5), B = +opt('--stability', 10);
const cohort = JSON.parse(fs.readFileSync(path.join(dir, 'cohort.json'), 'utf8'));
const recs = fs.readdirSync(dir).filter(f => f.endsWith('.csv')).sort().map(f => {
  const id = f.slice(0, -4), rs = GS.parseCSV(fs.readFileSync(path.join(dir, f), 'utf8'));
  return { id, rs, ...cohort[id], patient: cohort[id]?.patient || id.split('_')[0] };
});
const patients = [...new Set(recs.map(r => r.patient))].sort(), fold = p => patients.indexOf(p) % K;
const ARMS = ['ridge', 'mlp', 'ensemble', 'ridge-pooled', 'mlp-pop', 'mlp-ft'];

// ---- stats ----
const mean = x => x.reduce((s, v) => s + v, 0) / x.length, sd = x => { const m = mean(x); return Math.sqrt(x.reduce((s, v) => s + (v - m) ** 2, 0) / (x.length - 1)); };
const Phi = z => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), p = 0.3989423 * Math.exp(-z * z / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
function wilcoxon(d) { // paired signed-rank, normal approximation with mid-ranks
  d = d.filter(x => x !== 0); const n = d.length; if (n < 10) return NaN;
  const o = d.map((x, i) => [Math.abs(x), i]).sort((p, q) => p[0] - q[0]), rk = Array(n);
  for (let i = 0; i < n;) { let j = i; while (j + 1 < n && o[j + 1][0] === o[i][0]) j++; for (let k = i; k <= j; k++) rk[o[k][1]] = (i + j) / 2 + 1; i = j + 1; }
  const W = d.reduce((s, x, i) => s + (x > 0 ? rk[i] : 0), 0), z = (W - n * (n + 1) / 4) / Math.sqrt(n * (n + 1) * (2 * n + 1) / 24);
  return 2 * (1 - Phi(Math.abs(z)));
}
function clusterCI(R, stat, reps = 1000) { // patient-cluster bootstrap: windows and records of one patient are not independent
  const by = {}; R.forEach(r => (by[r.patient] ??= []).push(r)); const ids = Object.keys(by), v = [];
  let s = 12345; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let b = 0; b < reps; b++) { const x = stat(ids.flatMap(() => by[ids[Math.floor(rnd() * ids.length)]])); if (!Number.isNaN(x)) v.push(x); }
  v.sort((p, q) => p - q); return [v[Math.floor(0.025 * v.length)], v[Math.floor(0.975 * v.length)]];
}
const perPatient = (R, f) => { const by = {}; R.forEach(r => (by[r.patient] ??= []).push(f(r))); return Object.values(by).map(mean); };
const pfmt = p => (Number.isNaN(p) ? '–' : p < 1e-10 ? '<1e-10' : p.toExponential(1));
const wilson = (k, n) => { if (!n) return [NaN, NaN]; const p = k / n, z = 1.96, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)), d = 1 + z * z / n; return [(c - m) / d, (c + m) / d]; };

// ---- run ----
const rows = [], excluded = [], stab = [], pops = {};
for (const horizon of [30, 60]) {
  for (let f = 0; f < K; f++) {
    const test = recs.filter(r => fold(r.patient) === f), pool = recs.filter(r => fold(r.patient) !== f).map(r => r.rs);
    const X = [], Y = [];
    for (const s of pool) { const W = GS.windows(s, 6, horizon / 15, 15); X.push(...W.X); Y.push(...W.Y); }
    const pop = (pops[`${horizon}:${f}`] = GS.trainMLP(X, Y, { epochs: 20, seed: 1 }));
    for (const r of test) {
      for (const arm of ARMS) {
        const o = { horizon, alpha, step: 15, model: arm.split('-')[0] };
        if (arm === 'ridge-pooled') o.pool = pool;
        if (arm === 'mlp-pop') o.fixed = pop;
        if (arm === 'mlp-ft') Object.assign(o, { init: pop, epochs: 30 });
        try {
          const m = GS.fit(r.rs, o), t = m.test;
          rows.push({ id: r.id, patient: r.patient, type: r.type, sex: r.sex, age: r.age, hba1c: r.hba1c, horizon, arm, nTest: m.nTest,
            rmse: t.rmse, mae: t.mae, pRmse: t.persistenceRmse, pMae: t.persistenceMae, coverage: t.coverage, adaptive: t.coverageAdaptive,
            lowBand: t.byBand[0], tp: t.tp, fp: t.fp, fn: t.fn, tn: t.tn, ap: t.ap, leak: t.leakageFlag, scored: m.scored });
        } catch (e) { if (arm === 'ridge' && horizon === 30) excluded.push({ id: r.id, reason: e.message }); }
        process.stderr.write(`${horizon} min · fold ${f + 1}/${K} · ${r.id} · ${arm}        \r`);
      }
    }
  }
}
if (B) for (const r of recs) for (const model of ['ridge', 'mlp', 'mlp-ft']) {
  const o = { horizon: 30, alpha, step: 15, model: model.split('-')[0], ...(model === 'mlp-ft' ? { init: pops[`30:${fold(r.patient)}`], epochs: 30 } : {}) };
  try { stab.push({ id: r.id, model, ...GS.stability(r.rs, o, B) }); } catch { /* excluded above */ }
  process.stderr.write(`stability · ${r.id} · ${model}        \r`);
}

// ---- report ----
const f1 = (x, d = 1) => (x == null || Number.isNaN(x) ? '–' : x.toFixed(d)), pc = (x, d = 0) => (Number.isNaN(x) ? '–' : `${(100 * x).toFixed(d)}%`);
const pooled = R => {
  const s = k => R.reduce((t, r) => t + r[k], 0), n = s('nTest'), lows = s('tp') + s('fn'), N = lows + s('fp') + s('tn');
  const lb = R.reduce((t, r) => [t[0] + r.lowBand.n * (r.lowBand.coverage || 0), t[1] + r.lowBand.n], [0, 0]);
  return { n: R.length, rmse: mean(R.map(r => r.rmse)), rmseSd: sd(R.map(r => r.rmse)), mae: mean(R.map(r => r.mae)), pRmse: mean(R.map(r => r.pRmse)), pMae: mean(R.map(r => r.pMae)),
    coverage: R.reduce((t, r) => t + r.coverage * r.nTest, 0) / n, adaptive: R.reduce((t, r) => t + r.adaptive * r.nTest, 0) / n, lowBand: lb[0] / lb[1],
    tp: s('tp'), fp: s('fp'), fn: s('fn'), tn: s('tn'), lows, sens: s('tp') / (lows || 1), sensCI: clusterCI(R, Q => { const t = Q.reduce((a, r) => a + r.tp, 0), l = Q.reduce((a, r) => a + r.tp + r.fn, 0); return l ? t / l : NaN; }),
    rmseCI: clusterCI(R, Q => mean(Q.map(r => r.rmse))), patients: new Set(R.map(r => r.patient)).size, spec: s('tn') / (s('tn') + s('fp') || 1), ppv: s('tp') / (s('tp') + s('fp') || 1),
    ap: GS.avgPrecision(R.flatMap(r => r.scored)), prevalence: lows / (N || 1), nb: [0.05, 0.1, 0.2].map(pt => [GS.netBenefit(s('tp'), s('fp'), N, pt), GS.netBenefit(lows, N - lows, N, pt)]) };
};
const out = { date: new Date().toISOString(), dataset: 'ShanghaiT1DM/T2DM (doi:10.6084/m9.figshare.20444397)', alpha, folds: K,
  records: recs.length, patients: patients.length, excluded, summary: {}, subgroups: {}, wilcoxon: {}, stability: {} };
console.log(`\n# Shanghai T1DM/T2DM external validation\n${recs.length} records, ${patients.length} patients; ${excluded.length} records excluded (< 300 regular 15-min windows).` +
  ` Patient-grouped ${K}-fold for population arms. Target coverage ${100 - alpha * 100}%.\n`);
for (const h of [30, 60]) {
  console.log(`## ${h}-min horizon\n| Arm | Records | RMSE mean (95% CI) | MAE | Coverage | Low-band (<100) cov. | Adaptive | Lows | Sens (95% CI) | Spec | PPV | AP (prev.) | Net benefit ‰ at pt 0.05 / 0.1 / 0.2 (alert-all) |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|`);
  const P0 = pooled(rows.filter(r => r.horizon === h && r.arm === 'ridge'));
  console.log(`| persistence | ${P0.n} | ${f1(P0.pRmse)} | ${f1(P0.pMae)} | – | – | – | – | – | – | – | – | – |`);
  for (const arm of ARMS) {
    const R = rows.filter(r => r.horizon === h && r.arm === arm); if (!R.length) continue;
    const p = pooled(R); out.summary[`${h}:${arm}`] = { ...p, scored: undefined };
    console.log(`| ${arm} | ${p.n} | ${f1(p.rmse)} (${f1(p.rmseCI[0])}–${f1(p.rmseCI[1])}) | ${f1(p.mae)} | ${pc(p.coverage, 1)} | ${pc(p.lowBand)} | ${pc(p.adaptive, 1)} | ${p.lows} | ${pc(p.sens)} (${pc(p.sensCI[0])}–${pc(p.sensCI[1])}) | ${pc(p.spec)} | ${pc(p.ppv)} | ${f1(p.ap, 2)} (${f1(p.prevalence, 3)}) | ${p.nb.map(([m, all]) => `${f1(1000 * m)} (${f1(1000 * all)})`).join(' / ')} |`);
    const ref = Object.fromEntries(rows.filter(r => r.horizon === h && r.arm === 'ridge').map(r => [r.id, r.mae])), Rr = R.filter(r => r.id in ref);
    out.wilcoxon[`${h}:${arm}`] = { unit: 'patient (mean over records)', vsPersistence: wilcoxon(perPatient(R, r => r.mae - r.pMae)), vsRidge: arm === 'ridge' ? null : wilcoxon(perPatient(Rr, r => r.mae - ref[r.id])) };
  }
  console.log(`\nCIs: patient-cluster bootstrap (1,000). Paired Wilcoxon on per-patient MAE difference, p: ${ARMS.map(arm => { const w = out.wilcoxon[`${h}:${arm}`]; return w ? `${arm} vs persistence ${pfmt(w.vsPersistence)}${w.vsRidge != null ? `, vs ridge ${pfmt(w.vsRidge)}` : ''}` : ''; }).join('; ')}\n`);
}
const groups = { 'T1DM': r => r.type === 'T1DM', 'T2DM': r => r.type === 'T2DM', 'Female': r => r.sex === 'F', 'Male': r => r.sex === 'M',
  'Age <65': r => r.age < 65, 'Age ≥65': r => r.age >= 65, 'HbA1c <64 (8%)': r => r.hba1c != null && r.hba1c < 64, 'HbA1c ≥64 (8%)': r => r.hba1c >= 64 };
for (const arm of ['ridge', 'mlp-ft']) {
  console.log(`## Subgroups, 30 min, ${arm} (equalised odds: compare sensitivity and specificity across rows)\n| Group | Records | RMSE | Coverage | Low-band cov. | Lows | Sens | Spec |\n|---|---|---|---|---|---|---|---|`);
  for (const [g, fn] of Object.entries(groups)) {
    const R = rows.filter(r => r.horizon === 30 && r.arm === arm && fn(r)); if (!R.length) continue;
    const p = pooled(R); out.subgroups[`${arm}:${g}`] = { ...p, scored: undefined };
    console.log(`| ${g} | ${p.n} | ${f1(p.rmse)} | ${pc(p.coverage, 1)} | ${pc(p.lowBand)} | ${p.lows} | ${p.lows ? pc(p.sens) : '–'} | ${pc(p.spec)} |`);
  }
  console.log('');
}
if (stab.length) {
  console.log(`## Prediction stability, 30 min (${B} bootstrap refits per record)\n| Model | Records | MAPE mg/dL (mean) | CII (mean) | CII max |\n|---|---|---|---|---|`);
  for (const model of ['ridge', 'mlp', 'mlp-ft']) {
    const S = stab.filter(s => s.model === model); out.stability[model] = { n: S.length, mape: mean(S.map(s => s.mape)), cii: mean(S.map(s => s.cii)), ciiMax: Math.max(...S.map(s => s.cii)) };
    console.log(`| ${model} | ${S.length} | ${f1(out.stability[model].mape, 2)} | ${pc(out.stability[model].cii, 1)} | ${pc(out.stability[model].ciiMax, 1)} |`);
  }
}
// ---- alert threshold: calibrated risk of a low, alert when risk ≥ pt (decision theory; pt is the clinician's trade-off) ----
out.alert = {};
const nbDiff = pt => Q => { const sc = Q.flatMap(r => r.scored), d = GS.decisionCurve(sc).find(x => x.pt === pt); return d.risk - d.interval; };
for (const h of [30, 60]) for (const arm of ['ridge', 'mlp-ft']) {
  const R = rows.filter(r => r.horizon === h && r.arm === arm), sc = R.flatMap(r => r.scored), dc = GS.decisionCurve(sc), c = GS.riskCalibration(sc), perDay = 1440 / 15;
  const iv = sc.filter(x => x[0] < 70), ivTp = iv.filter(x => x[1]).length, L = sc.filter(x => x[1]).length;
  out.alert[`${h}:${arm}`] = { calibration: c, decisionCurve: dc, interval: { sens: ivTp / L, ppv: ivTp / iv.length, alertsPerDay: iv.length / sc.length * perDay }, nbGain10: nbDiff(0.1)(R), nbGain10CI: clusterCI(R, nbDiff(0.1)) };
  console.log(`## Alert rule, ${h} min, ${arm}: risk of low (conformal) vs interval edge\nRisk calibration: Brier ${f1(c.brier, 4)}, observed ${pc(c.observed, 2)} vs mean predicted ${pc(c.predicted, 2)}, recalibration intercept ${f1(c.intercept, 2)} / slope ${f1(c.slope, 2)} (ideal 0 / 1), AUROC ${f1(c.auroc, 3)}.`);
  console.log(`Interval edge rule: sens ${pc(ivTp / L)}, PPV ${pc(ivTp / iv.length)}, ${f1(iv.length / sc.length * perDay)} alerts per day awake-or-asleep (per 24 h of eligible readings).\n`);
  console.log('| pt (false alerts per caught low) | Sens | PPV | Alerts / 24 h | NB risk rule ‰ | NB interval rule ‰ | NB alert-all ‰ |\n|---|---|---|---|---|---|---|');
  for (const d of dc) console.log(`| ${d.pt} (${f1(1 / d.pt - 1, 0)}) | ${pc(d.sens)} | ${pc(d.ppv)} | ${f1(d.alertRate * perDay)} | ${f1(1000 * d.risk)} | ${f1(1000 * d.interval)} | ${f1(1000 * d.all)} |`);
  // Cross-validated recalibration (grouped by patient): logistic intercept/slope learned on the other folds' patients,
  // applied to held-out patients. Never fitted on the patients it is scored on.
  const sig = z => 1 / (1 + Math.exp(-z)), lg = p => { p = Math.min(1 - 1e-4, Math.max(1e-4, p)); return Math.log(p / (1 - p)); };
  const coef = Array.from({ length: K }, (_, f) => GS.riskCalibration(R.filter(r => fold(r.patient) !== f).flatMap(r => r.scored)));
  const rc = R.flatMap(r => { const c = coef[fold(r.patient)]; return r.scored.map(x => [x[0], x[1], sig(c.intercept + c.slope * lg(x[2]))]); });
  const dcR = GS.decisionCurve(rc), cR = GS.riskCalibration(rc);
  out.alert[`${h}:${arm}`].recalibrated = { calibration: cR, decisionCurve: dcR, coefficients: coef.map(c => [c.intercept, c.slope]) };
  console.log(`\nCross-validated recalibration (patient-grouped ${K}-fold): observed ${pc(cR.observed, 2)} vs predicted ${pc(cR.predicted, 2)}, intercept ${f1(cR.intercept, 2)} / slope ${f1(cR.slope, 2)}, Brier ${f1(cR.brier, 4)}.`);
  console.log('| pt | Sens | PPV | Alerts / 24 h | NB recalibrated risk ‰ |\n|---|---|---|---|---|');
  for (const d of dcR) console.log(`| ${d.pt} | ${pc(d.sens)} | ${pc(d.ppv)} | ${f1(d.alertRate * perDay)} | ${f1(1000 * d.risk)} |`);
  const g = out.alert[`${h}:${arm}`];
  console.log(`\nNet-benefit gain of risk rule over interval rule at pt 0.1: ${f1(1000 * g.nbGain10)}‰ (95% patient-cluster CI ${f1(1000 * g.nbGain10CI[0])} to ${f1(1000 * g.nbGain10CI[1])}).\n`);
}
if (B) {
  console.log(`## Alert stability with risk rule pt 0.1 (${B} bootstrap refits)\n| Model | CII interval rule | CII risk rule |\n|---|---|---|`);
  for (const model of ['ridge', 'mlp-ft']) {
    const S = [];
    for (const r of recs) { const o = { horizon: 30, alpha, step: 15, model: model.split('-')[0], alert: 0.1, ...(model === 'mlp-ft' ? { init: pops[`30:${fold(r.patient)}`], epochs: 30 } : {}) }; try { S.push(GS.stability(r.rs, o, B).cii); } catch { /* excluded */ } }
    out.stability[`${model}:risk0.1`] = { n: S.length, cii: mean(S) };
    console.log(`| ${model} | ${pc(out.stability[model].cii, 1)} | ${pc(mean(S), 1)} |`);
  }
}
const leaks = rows.filter(r => r.leak).length;
console.log(`\nLeakage tripwire (AP or sens&spec > 0.99 with ≥20 lows): ${leaks} of ${rows.length} fits flagged.`);
out.leakageFlags = leaks;
out.rows = rows.map(({ scored, sex, age, hba1c, ...r }) => r); // model scores only, no personal details
const file = opt('--out');
if (file) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(out, null, 1)); console.log(`Saved ${file}`); }
