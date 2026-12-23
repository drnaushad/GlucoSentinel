#!/usr/bin/env node
/* OhioT1DM benchmark (BGLP protocol): per patient, fit on *-ws-training.xml, score on *-ws-testing.xml.
   Usage: node scripts/ohio.js <OhioT1DM dir> [--alpha 0.1] [--models ridge,mlp,ensemble] [--mondrian] [--pop] [--out results/ohio.json]
   --pop adds 'mlp-pop': a network pretrained on the OTHER patients (leave-one-patient-out), fine-tuned per patient.
   Data requires a DUA (http://smarthealth.cs.ohio.edu/OhioT1DM-dataset.html). Never commit raw files. */
const fs = require('fs'), path = require('path');
const GS = require('../app/core.js');
const a = process.argv.slice(2), dir = a.find((x, i) => !x.startsWith('--') && !(a[i - 1] || '').match(/^--(alpha|models|out)$/));
const opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
if (!dir) { console.error('Usage: node scripts/ohio.js <OhioT1DM dir> [--alpha 0.1] [--models ridge,mlp,ensemble] [--mondrian] [--pop] [--out file.json]'); process.exit(2); }

const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p) : files.push(p); } })(dir);
const pairs = {};
for (const f of files) {
  const m = path.basename(f).match(/^(\d+)-ws-(training|testing)\.xml$/);
  if (m) (pairs[m[1]] ??= {})[m[2]] = f;
}
const ids = Object.keys(pairs).filter(id => pairs[id].training && pairs[id].testing).sort();
if (!ids.length) { console.error(`No <id>-ws-training.xml / <id>-ws-testing.xml pairs under ${dir}`); process.exit(1); }

const alpha = +opt('--alpha', 0.1), mondrian = a.includes('--mondrian'), models = opt('--models', 'ridge,mlp,ensemble').split(',');
if (a.includes('--pop')) models.push('mlp-pop');
const data = Object.fromEntries(ids.map(id => [id, {
  tr: GS.parseOhioXML(fs.readFileSync(pairs[id].training, 'utf8')), te: GS.parseOhioXML(fs.readFileSync(pairs[id].testing, 'utf8')) }]));

const rows = [];
for (const horizon of [30, 60]) {
  for (const id of ids) {
    for (const model of models) {
      try {
        let o = { horizon, alpha, mondrian, test: data[id].te, model };
        if (model === 'mlp-pop') { // leave-one-patient-out pretraining on other patients' training files only
          const X = [], Y = [];
          for (const other of ids) if (other !== id) { const W = GS.windows(data[other].tr, 6, horizon / 5, 5); X.push(...W.X); Y.push(...W.Y); }
          o = { ...o, model: 'mlp', init: GS.trainMLP(X, Y, { epochs: 20 }), epochs: 30 };
        }
        const { test: t, nTest, q } = GS.fit(data[id].tr, o);
        rows.push({ id, horizon, model, nTest, rmse: t.rmse, mae: t.mae, persistMae: t.persistenceMae, coverage: t.coverage, adaptive: t.coverageAdaptive,
          lowBand: t.byBand[0].coverage, night: t.night.coverage, halfWidth: q, sens: t.sens, ppv: t.ppv, lows: t.tp + t.fn, drift: t.drift });
      } catch (e) { rows.push({ id, horizon, model, error: e.message }); }
      process.stderr.write(`${horizon} min · ${id} · ${model}      \r`);
    }
  }
}

const f = (x, d = 1) => (x == null || Number.isNaN(x) ? '–' : x.toFixed(d)), pc = x => `${f(100 * x, 0)}%`;
console.log('\n| Patient | h | Model | RMSE | MAE | No-change MAE | Coverage | Adaptive | Low band | Night | Sens (lows) | PPV |\n|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of rows) console.log(r.error ? `| ${r.id} | ${r.horizon} | ${r.model} | ${r.error} |` :
  `| ${r.id} | ${r.horizon} | ${r.model} | ${f(r.rmse)} | ${f(r.mae)} | ${f(r.persistMae)} | ${pc(r.coverage)} | ${pc(r.adaptive)} | ${pc(r.lowBand)} | ${pc(r.night)} | ${pc(r.sens)} (${r.lows}) | ${pc(r.ppv)} |`);
console.log('\n| h | Model | Patients | Mean RMSE | Mean MAE | No-change MAE | Coverage | Adaptive | Low-band coverage |\n|---|---|---|---|---|---|---|---|---|');
for (const h of [30, 60]) for (const model of models) {
  const R = rows.filter(r => r.horizon === h && r.model === model && !r.error), m = k => R.reduce((s, r) => s + r[k], 0) / R.length;
  if (R.length) console.log(`| ${h} | ${model} | ${R.length} | ${f(m('rmse'))} | ${f(m('mae'))} | ${f(m('persistMae'))} | ${pc(m('coverage'))} | ${pc(m('adaptive'))} | ${pc(m('lowBand'))} |`);
}
console.log(`\nTarget coverage ${100 - alpha * 100}%. Reference (OhioT1DM, literature): evidential attention RNN + meta-learning RMSE 18.64 @30 min, 31.07 @60 min (Zhu et al.).`);
const out = opt('--out');
if (out) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify({ date: new Date().toISOString(), alpha, mondrian, models, rows }, null, 2)); console.log(`Saved ${out}`); }
