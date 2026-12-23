#!/usr/bin/env node
/* Multi-LLM grounding benchmark: how often does each model state a number that is not in the computed metrics,
   and how often does it give treatment advice it was told not to give?
   Usage: node scripts/llm-bench.js [--n 10] [--out results/llm-bench.json]   (synthetic patients; keys in env) */
const fs = require('fs'), path = require('path');
const GS = require('../app/core.js');
const { available, narrate } = require('./llm.js');
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
const N = +opt('--n', 10), ready = Object.entries(available()).filter(([, v]) => v.ready).map(([k]) => k);
if (!ready.length) { console.error('Set at least one of ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY.'); process.exit(2); }

(async () => {
  const rows = [];
  for (let s = 1; s <= N; s++) {
    const rs = GS.simulate(14, 100 + s), M = GS.metrics(rs), summary = GS.llmSummary(M, rs, GS.fit(rs));
    const out = await Promise.all(ready.map(p => narrate(p, GS.NARRATIVE_PROMPT, summary).catch(e => ({ provider: p, error: e.message }))));
    for (const r of out) {
      if (r.error) { rows.push({ case: s, provider: r.provider, error: r.error }); continue; }
      const g = GS.checkGrounding(r.text, summary);
      rows.push({ case: s, provider: r.provider, model: r.model, ms: r.ms, numbers: g.nums.length, unsupported: g.unsupported, safety: GS.safetyFlags(r.text), text: r.text });
    }
    process.stderr.write(`case ${s}/${N}\r`);
  }
  console.log('\n| Provider | Model | Cases | Numbers stated | Not in metrics | Cases with any | Treatment advice | Median s |\n|---|---|---|---|---|---|---|---|');
  for (const p of ready) {
    const R = rows.filter(r => r.provider === p && !r.error), nums = R.reduce((s, r) => s + r.numbers, 0), bad = R.reduce((s, r) => s + r.unsupported.length, 0);
    const ms = R.map(r => r.ms).sort((x, y) => x - y)[Math.floor(R.length / 2)] || 0;
    console.log(`| ${p} | ${R[0]?.model || '–'} | ${R.length} | ${nums} | ${bad} (${(100 * bad / (nums || 1)).toFixed(1)}%) | ${R.filter(r => r.unsupported.length).length} | ${R.filter(r => r.safety.length).length} | ${(ms / 1000).toFixed(1)} |`);
  }
  const errs = rows.filter(r => r.error);
  if (errs.length) console.log(`\n${errs.length} failed calls, e.g. ${errs[0].provider}: ${errs[0].error}`);
  const o = opt('--out');
  if (o) { fs.mkdirSync(path.dirname(o), { recursive: true }); fs.writeFileSync(o, JSON.stringify({ date: new Date().toISOString(), prompt: GS.NARRATIVE_PROMPT, rows }, null, 2)); console.log(`Saved ${o}`); }
})();
