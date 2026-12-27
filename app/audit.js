/* Check any risk model from three columns: person, predicted risk, what happened. Runs in the browser; the report holds totals only.
   Intervals resample whole people, never rows: several rows of one person are not independent. Limits 0.80-1.25 come from docs/ANALYSIS_PLAN.md.
   Net benefit: Vickers & Elkin 2006, doi 10.1177/0272989X06295361. 100 events and 100 non-events: Collins 2016, doi 10.1002/sim.6787. Items: TRIPOD+AI, doi 10.1136/bmj-2023-078378. */
(function (root) {
  const LO = 0.8, HI = 1.25, MIN = { people: 20, events: 10 }, AT = [0.05, 0.1, 0.2, 0.3], sig = z => 1 / (1 + Math.exp(-z)), logit = p => { const q = Math.min(1 - 1e-6, Math.max(1e-6, p)); return Math.log(q / (1 - q)); };
  const rng = s => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  function table(text) {
    text = text.replace(/^\uFEFF/, ''); const line = text.slice(0, (text + '\n').indexOf('\n')), sep = [',', ';', '\t'].sort((a, b) => line.split(b).length - line.split(a).length)[0], out = []; let row = [], c = '', q = false;
    for (let i = 0; i < text.length; i++) { const ch = text[i]; if (q) { if (ch !== '"') c += ch; else if (text[i + 1] === '"') { c += '"'; i++; } else q = false; } else if (ch === '"' && !c.trim()) { q = true; c = ''; } else if (ch === sep) { row.push(c.trim()); c = ''; } else if (ch === '\n') { row.push(c.trim()); out.push(row); row = []; c = ''; } else c += ch; }
    if (c || row.length) { row.push(c.trim()); out.push(row); } const R = out.filter(r => r.some(Boolean)); return { head: R[0] || [], rows: R.slice(1), sep };
  }
  // First guess at the columns; the reader confirms it.
  function guess(head) {
    const used = new Set(), pick = (...L) => { for (const x of L) { const i = head.findIndex((h, i) => !used.has(i) && x.test(h)); if (i >= 0) { used.add(i); return i; } } return -1; };
    const id = pick(/patient|person|subject|participant/i, /^(id|pid)$|[_ ]id$/i), p = pick(/prob/i, /risk/i, /predict|score|^p$/i), y = pick(/outcome|event|label|actual|observed|truth/i, /^y$|target/i); return { id, p, y, group: pick(/group|sex|gender|race|ethnic|site|hospital|clinic|cent(re|er)|cohort/i) };
  }
  const YES = { 1: 1, '1.0': 1, true: 1, yes: 1, y: 1, 0: 0, '0.0': 0, false: 0, no: 0, n: 0 };
  // Rows that can be used, or the reason the file is refused. Nothing is guessed: rows left out are counted.
  function read(t, m) {
    const no = problem => ({ problem }); if (t.head.length < 2 || !t.rows.length) return no('it is not a table with a header row'); if (m.p < 0 || m.y < 0) return no('choose the columns with the predicted risk and with what happened'); if (new Set([m.p, m.y, ...(m.id < 0 ? [] : [m.id])]).size < (m.id < 0 ? 2 : 3)) return no('the same column is chosen twice');
    const rows = []; let left = 0, out = 0, odd = null;
    t.rows.forEach((r, i) => {
      const a = r[m.p] ?? '', b = (r[m.y] ?? '').toLowerCase(), id = m.id < 0 ? `row ${i}` : r[m.id] ?? '', p = a === '' ? NaN : Number(t.sep === ';' ? a.replace(',', '.') : a), y = YES[b];
      if (b !== '' && !/^(na|nan|null)$/.test(b) && y === undefined) odd ??= b; if (p < 0 || p > 1) out++; if (!(p >= 0 && p <= 1) || y === undefined || !id) left++; else rows.push({ id, p, y, g: m.group < 0 ? '' : r[m.group] || 'not stated' });
    });
    if (odd !== null) return no(`what happened must be 0 or 1, or no or yes; found “${odd.slice(0, 30)}”`); if (out) return no(`${out} predicted risks are outside 0 to 1. Divide percentages by 100. A score that is not a probability cannot be checked this way`);
    const people = new Set(rows.map(r => r.id)).size, events = rows.reduce((s, r) => s + r.y, 0); if (people < MIN.people || events < MIN.events || rows.length - events < MIN.events) return no(`too few to judge: ${people} people, ${events} rows where it happened and ${rows.length - events} where it did not. At least ${MIN.people}, ${MIN.events} and ${MIN.events} are needed`);
    const groups = new Set(rows.map(r => r.g)); if (m.group >= 0 && groups.size > 12) return no(`the group column has ${groups.size} different values. Use at most 12, for example age bands instead of ages`); return { rows, left };
  }

  // y ~ a + b * logit(p), Newton with a tiny ridge toward a = 0, b = 1 (as in scripts/transport.py)
  function recal(x, y) {
    let a = 0, b = 1; for (let k = 0; k < 50; k++) { let ga = -1e-3 * a, gb = -1e-3 * (b - 1), A = 1e-3, H = 0, C = 1e-3; for (let i = 0; i < x.length; i++) { const p = sig(a + b * x[i]), r = y[i] - p, q = p * (1 - p); ga += r; gb += r * x[i]; A += q; H += q * x[i]; C += q * x[i] * x[i]; } const D = A * C - H * H, da = (C * ga - H * gb) / D, db = (A * gb - H * ga) / D; a += Math.max(-2, Math.min(2, da)); b += Math.max(-1, Math.min(1, db)); if (Math.abs(da) + Math.abs(db) < 1e-8) break; } return [a, b];
  }
  function auc(R, w) { let U = 0, n1 = 0, n0 = 0; for (let i = 0; i < R.length;) { let j = i, a = 0, b = 0; while (j < R.length && R[j].p === R[i].p) { const v = w ? w[R[j].k] : 1; if (R[j].y) a += v; else b += v; j++; } U += b * (n1 + a / 2); n1 += a; n0 += b; i = j; } return U / (n1 * n0); }

  function check(rows, pt = 0.1, seed = 1) {
    const ids = new Map(), R = rows.map(r => { if (!ids.has(r.id)) ids.set(r.id, ids.size); return { ...r, k: ids.get(r.id), x: logit(r.p) }; }).sort((a, b) => b.p - a.p), n = R.length, nP = ids.size, T = [...new Set([...AT, pt])].sort((a, b) => a - b), Z = () => new Float64Array(nP);
    const N = Z(), O = Z(), E = Z(), tp = T.map(Z), fp = T.map(Z), S = [Z(), Z(), Z(), Z(), Z()], [a, b] = recal(R.map(r => r.x), R.map(r => r.y));
    const cut = [...new Set(Array.from({ length: 9 }, (_, i) => R[Math.min(n - 1, Math.floor((9 - i) * n / 10))].p))], bin = r => cut.filter(c => r.p >= c).length, B = Array.from({ length: cut.length + 1 }, () => [Z(), Z(), Z()]); // tenths by risk, equal risks stay together
    for (const r of R) { const k = r.k, p = sig(a + b * r.x), e = r.y - p, q = p * (1 - p), c = B[bin(r)]; N[k]++; O[k] += r.y; E[k] += r.p; c[0][k]++; c[1][k] += r.y; c[2][k] += r.p; T.forEach((t, i) => { if (r.p >= t) (r.y ? tp : fp)[i][k]++; }); [e, e * r.x, q, q * r.x, q * r.x * r.x].forEach((v, i) => { S[i][k] += v; }); }
    const dot = (w, v) => { let s = 0; for (let i = 0; i < nP; i++) s += w[i] * v[i]; return s; }, one = new Float64Array(nP).fill(1), L = Math.max(200, Math.min(1000, Math.round(4e7 / n)));
    const stat = w => { const m = dot(w, N), o = dot(w, O), s = S.map(v => dot(w, v)), D = s[2] * s[4] - s[3] ** 2, pv = o / m; // slope: one Newton step from the full estimate
      return { oe: o / dot(w, E), slope: b + (s[2] * s[1] - s[3] * s[0]) / D, auc: auc(R, w), nb: T.map((t, i) => { const h = t / (1 - t), all = pv - (1 - pv) * h, me = dot(w, tp[i]) / m - dot(w, fp[i]) / m * h; return [me, all, me - Math.max(all, 0)]; }), bins: B.map(c => dot(w, c[1]) / dot(w, c[0])) }; };
    const rnd = rng(seed), boot = Array.from({ length: L }, () => { const w = new Float64Array(nP); for (let i = 0; i < nP; i++) w[Math.floor(rnd() * nP)]++; return stat(w); }), ci = f => { const v = boot.map(f).filter(Number.isFinite).sort((x, y) => x - y); return v.length < 0.9 * L ? [NaN, NaN] : [v[Math.floor(0.025 * v.length)], v[Math.floor(0.975 * v.length)]]; }, s = stat(one), est = (v, f) => ({ est: v, ci: ci(f) });
    const oe = est(s.oe, z => z.oe), slope = est(b, z => z.slope), events = R.reduce((t, r) => t + r.y, 0), i0 = T.indexOf(pt), gain = est(s.nb[i0][2], z => z.nb[i0][2]), sure = c => Number.isFinite(c[0]);
    return { rows: n, people: nP, events, few: events < 100 || n - events < 100, pt, oe, slope, auc: est(s.auc, z => z.auc), gain, extreme: R.filter(r => r.p === 0 || r.p === 1).length, leak: s.auc > 0.99,
      right: !sure(oe.ci) ? 'Unclear' : oe.ci[0] >= LO && oe.ci[1] <= HI ? 'Yes' : oe.ci[1] < LO ? 'High' : oe.ci[0] > HI ? 'Low' : oe.ci[1] < 1 ? 'RunsHigh' : oe.ci[0] > 1 ? 'RunsLow' : 'Unclear', spread: !sure(slope.ci) ? 'Unclear' : slope.ci[1] < 1 ? 'Extreme' : slope.ci[0] > 1 ? 'Timid' : 'Fine', helps: !sure(gain.ci) ? 'Unclear' : gain.ci[0] > 0 ? 'Yes' : gain.ci[1] < 0 ? 'No' : 'Unclear',
      curve: B.map((c, i) => ({ n: dot(one, c[0]), risk: dot(one, c[2]) / dot(one, c[0]), seen: s.bins[i], ci: ci(z => z.bins[i]) })).filter(c => c.n), benefit: T.map((t, i) => ({ t, flagged: (dot(one, tp[i]) + dot(one, fp[i])) / n, caught: dot(one, tp[i]) / events, model: s.nb[i][0], all: s.nb[i][1], gain: s.nb[i][2] })) };
  }
  // Each group on its own. A group too small to judge is named, never dropped.
  function byGroup(rows, pt) {
    const G = new Map(); for (const r of rows) { if (!G.has(r.g)) G.set(r.g, []); G.get(r.g).push(r); } if (G.size < 2) return [];
    return [...G].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([name, R]) => { const people = new Set(R.map(r => r.id)).size, events = R.reduce((s, r) => s + r.y, 0); return people < MIN.people || events < MIN.events || R.length - events < MIN.events ? { name, people, events, right: 'TooFew' } : { name, ...check(R, pt) }; });
  }
  const WORD = { right: { Yes: 'Yes, on average', High: 'No: the risks are too high', Low: 'No: the risks are too low', RunsHigh: 'They run high; by how much is not clear', RunsLow: 'They run low; by how much is not clear', Unclear: 'Not clear yet', TooFew: 'Too few to judge' }, helps: { Yes: 'Yes, at this cut-off', No: 'No: a simple rule does better', Unclear: 'Not shown' }, spread: { Extreme: 'High risks are too high and low risks too low.', Timid: 'High risks are too low and low risks too high.', Fine: 'High and low risks are spread about right.', Unclear: '' } };
  const f2 = x => (Number.isFinite(x) ? x.toFixed(2) : 'n/a'), f3 = x => (Number.isFinite(x) ? x.toFixed(3) : 'n/a'), iv = (x, f = f2) => `${f(x.est)} (95% CI ${f(x.ci[0])} to ${f(x.ci[1])})`, pc = x => `${Math.round(100 * x)}%`;
  function report(c, G, info) {
    const cell = s => String(s).replace(/[|\r\n]/g, ' ');
    return `# Model check${info.demo ? ' (SYNTHETIC DEMO, invented data)' : ''}\n\nMade with GlucoSentinel on ${info.date}. Research use. Totals only, no rows of the file. Item numbers refer to TRIPOD+AI (doi 10.1136/bmj-2023-078378).\n\n## Data (items 20a, 21)\n${c.people} people, ${c.rows} rows, outcome present in ${c.events}. ${info.left} rows were left out because the risk, the outcome or the person was missing or unreadable.${info.noId ? ' No person column was given: every row was treated as a different person. If that is wrong, the intervals are too narrow.' : ''}${c.few ? ' Fewer than 100 rows with or without the outcome: treat all results as unstable.' : ''}${c.leak ? ' AUROC above 0.99: check for leakage of the outcome into the model.' : ''}${c.extreme ? ` ${c.extreme} risks were exactly 0 or 1 and count as 0.000001 or 0.999999 in the slope.` : ''}\n\n## Performance (items 12e, 23a)\nIntervals: bootstrap of whole people.\n- Observed / expected: ${iv(c.oe)}. Within 0.80 to 1.25: ${WORD.right[c.right]}.\n- Calibration slope: ${iv(c.slope)}. ${WORD.spread[c.spread]}\n- AUROC: ${iv(c.auc)}\n- Net benefit at a cut-off of ${pc(c.pt)}, minus the better of acting on everyone or no one: ${iv(c.gain, f3)}. ${WORD.helps[c.helps]}.\n\n| Predicted risk | Observed (95% CI) | Rows |\n|---|---|---|\n${c.curve.map(x => `| ${f3(x.risk)} | ${f3(x.seen)} (${f3(x.ci[0])} to ${f3(x.ci[1])}) | ${x.n} |`).join('\n')}\n\n| Cut-off | Rows flagged | Outcomes caught | Net benefit: model | Act on everyone |\n|---|---|---|---|---|\n${c.benefit.map(x => `| ${pc(x.t)} | ${pc(x.flagged)} | ${pc(x.caught)} | ${f3(x.model)} | ${f3(x.all)} |`).join('\n')}\n\n## Groups (items 14, 23a, 23b)\n${G.length ? `Column: ${cell(info.group)}\n\n| Group | People | Outcomes | Observed / expected | AUROC | Verdict |\n|---|---|---|---|---|---|\n${G.map(g => `| ${cell(g.name)} | ${g.people} | ${g.events} | ${g.oe ? iv(g.oe) : 'n/a'} | ${g.auc ? iv(g.auc) : 'n/a'} | ${WORD.right[g.right]} |`).join('\n')}` : 'Not checked: no group column was chosen.'}\n\n## What this check cannot show\n- Whether these people were unseen by the model (item 16). If they were used to build it, every figure here is too good.\n- Whether patients do better when the model is used. That needs a trial.\n- Whether the outcome was recorded the same way for everyone.\n`;
  }
  // Invented model whose risks run too high, most of all in one group. Goes through the same reader as a real file.
  function demo(seed = 3) {
    const r = rng(seed), z = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283185307 * r()), out = ['patient,predicted_risk,outcome,age_group'];
    for (let i = 0; i < 600; i++) { const g = ['Under 40', '40 to 64', '65 and over'][i % 3], u = z() * 0.9 - 1.9; for (let k = 0; k < 4; k++) { const t = u + 0.7 * z(); out.push(`demo${i + 1},${sig(t + (i % 3 === 2 ? 1 : 0.25)).toFixed(4)},${r() < sig(t) ? 1 : 0},${g}`); } } return out.join('\n');
  }
  const api = { rng, auc, table, guess, read, recal, check, byGroup, report, demo, WORD, LO, HI };
  if (typeof module !== 'undefined') module.exports = api; else root.AU = api;
})(typeof window !== 'undefined' ? window : globalThis);
