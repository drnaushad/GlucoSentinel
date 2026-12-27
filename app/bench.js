/* Test any low-glucose warning on a CSV of person, time, glucose and the model's score. Same definitions as the study (docs/ANALYSIS_PLAN.md, scripts/transport.py, scripts/benchmark.py),
   and checked against its results: tests/bench.test.js, results/bench-check.json. The model meets the 80 mg/dL alarm and a trend alert (the last 15-minute change continued for 10 minutes; for early notice, for 15, the look-ahead that did best in docs/DEPTH_CHECKS.md) at
   the same number of false alerts. Risks are judged as in app/audit.js. Runs in the browser; the report holds totals only. */
(function (root) {
  const A = typeof module !== 'undefined' ? require('./audit.js') : root.AU, LOW = 70, DAY = 96, H = 8, DAYS = 42, AHEAD = 10, EARLY = 15, USEFUL = 0.05, K = 10, WAIT = 7 * DAY, NEED = 288, MIN = { people: 10, lows: 50 }; // people and lows: inclusion rule of the analysis plan
  const TIME = /^(\d{4})[-/](\d\d?)[-/](\d\d?)[ T](\d\d?):(\d\d)(?::(\d\d)(?:\.\d+)?)?\s*(?:Z|[+-]\d\d:?\d\d)?$/;
  // Clock time as written. Only the time between readings matters, so a zone is not applied and no clock change can move a reading.
  const stamp = s => { const m = TIME.exec(s); if (m) { const t = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)), d = new Date(t); return d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3] && +m[4] < 24 && +m[5] < 60 ? t : NaN; } return /^[1-4]\d{9}(\d{3})?$/.test(s) ? +s * (s.length === 10 ? 1000 : 1) : NaN; };

  function guess(head) {
    const used = new Set(), pick = (...L) => { for (const x of L) { const i = head.findIndex((h, i) => !used.has(i) && x.test(h)); if (i >= 0) { used.add(i); return i; } } return -1; };
    const id = pick(/patient|person|subject|participant/i, /^(id|pid)$|[_ ]id$/i), t = pick(/time|date/i, /^t$/i), s = pick(/risk|prob|score|predict/i), g = pick(/gluc|cgm|sgv|mg|mmol/i, /^(g|bg|value)$/i); return { id, t, g, s };
  }
  // One value per 15-minute slot (centre 5-minute bin, else the earlier, else the later) with the score given at that reading. First 42 days with data. Gaps stay empty.
  function slots(R) {
    const m = new Map(); for (const r of R) { const b = Math.round(r.t / 300000), s = Math.floor((b + 1) / 3), p = [1, 0, 2][(((b + 1) % 3) + 3) % 3], o = m.get(s); if (!o || p < o.p) m.set(s, { p, g: r.g, s: r.s }); }
    let k = [...m.keys()].sort((a, b) => a - b); const d = [...new Set(k.map(s => Math.floor(s / DAY)))], end = d[Math.min(DAYS, d.length) - 1]; k = k.filter(s => Math.floor(s / DAY) <= end);
    const n = k[k.length - 1] - k[0] + 1, g = new Float64Array(n).fill(NaN), sc = new Float64Array(n).fill(NaN); for (const s of k) { g[s - k[0]] = m.get(s).g; sc[s - k[0]] = m.get(s).s; } return { g, sc };
  }
  // One person: decision points with a score (u), what followed (y), lows that count (ev), and the scores of the three alerts at each point.
  function person(id, R) {
    const { g, sc } = slots(R), n = g.length, low = new Int32Array(n + 1), dp = new Uint8Array(n), use = new Uint8Array(n), u = [], y = [], ev = []; let run = 0, blank = 0;
    for (let i = 0; i < n; i++) { low[i + 1] = low[i] + (g[i] < LOW); run = Number.isNaN(g[i]) ? 0 : run + 1; if (run >= H + 3 && g[i - 2] >= LOW) dp[i - 2] = 1; }
    for (let i = 0; i < n; i++) if (dp[i]) { if (Number.isNaN(sc[i])) blank++; else { use[i] = 1; u.push(i); y.push(low[i + 3] - low[i + 1] > 0 ? 1 : 0); } }
    for (let i = 5; i < n - 1; i++) if (g[i] < LOW && g[i + 1] < LOW && !(g[i - 1] < LOW) && dp[i - 1] && dp[i - 2] && use[i - 1]) ev.push(i);
    return { id, n, low, u, y, ev, blank, s: { model: u.map(i => sc[i]), trend: u.map(i => -(g[i] + AHEAD / 15 * (g[i] - g[i - 1]))), early: u.map(i => -(g[i] + EARLY / 15 * (g[i] - g[i - 1]))), alarm: u.map(i => -g[i]) }, on: new Uint8Array(n + 6) };
  }
  // Lows caught (alert 15 to 60 min before), false alert episodes, lows flagged 30 to 60 min before and, if asked, warning times at one cut-off.
  function judge(p, s, cut, lead) {
    const { u, on, low, n } = p; let f = 0, k = 0, e = 0, a = -9, b = -9; const end = () => { if (b >= 0 && low[Math.min(b + 5, n)] - low[a + 1] === 0) f++; };
    for (let j = 0; j < u.length; j++) if (s[j] >= cut) { const i = u[j]; on[i] = 1; if (i - b > 2) { end(); a = i; } b = i; } end();
    for (const i of p.ev) { const q = on[i - 4] ? 4 : on[i - 3] ? 3 : on[i - 2] ? 2 : on[i - 1] ? 1 : 0; if (q) { k++; if (q > 1) e++; if (lead) lead.push(15 * q); } }
    for (let j = 0; j < u.length; j++) on[u[j]] = 0; return [k, f, e];
  }
  const quant = (v, q) => { const x = (v.length - 1) * q, i = Math.floor(x); return v[i] + (v[Math.min(i + 1, v.length - 1)] - v[i]) * (x - i); };
  const cuts = P => k => { const v = new Float64Array(P.reduce((t, p) => t + p.u.length, 0)); let c = 0; for (const p of P) { v.set(p.s[k], c); c += p.u.length; } v.sort(); return [...new Set(Array.from({ length: 90 }, (_, i) => quant(v, 1 - 0.0005 * 1000 ** (i / 89))))].sort((a, b) => b - a); };
  // Share caught at a given number of false alerts, on the line between neighbouring cut-offs.
  function at(C, F, x) { const o = F.map((f, i) => i).sort((a, b) => F[a] - F[b] || a - b), n = o.length; if (x < F[o[0]]) return C[o[0]]; if (x >= F[o[n - 1]]) return C[o[n - 1]]; let j = 0; while (j < n - 1 && F[o[j + 1]] <= x) j++; const a = o[j], b = o[j + 1]; return C[a] + (C[b] - C[a]) * (x - F[a]) / (F[b] - F[a]); }

  // Rows that can be used, or the reason the file is refused.
  function read(t, m) {
    const no = problem => ({ problem }); if (t.head.length < 4 || !t.rows.length) return no('it needs a header row and four columns: person, time, glucose and the model’s score'); const L = [m.id, m.t, m.g, m.s]; if (L.some(i => i < 0)) return no('choose all four columns'); if (new Set(L).size < 4) return no('the same column is chosen twice');
    const by = new Map(), num = a => (a === '' ? NaN : Number(t.sep === ';' ? a.replace(',', '.') : a)); let left = 0, badTime = 0; const V = [];
    for (const r of t.rows) {
      const id = r[m.id] ?? '', x = stamp(r[m.t] ?? ''), w = r[m.g] ?? '', lim = /^(<|low$|lo$)/i.test(w) ? 39 : /^(>|high$|hi$)/i.test(w) ? 401 : 0, g = lim || num(w), s = num(r[m.s] ?? ''); if (Number.isNaN(x)) badTime++;
      if (!id || !(g > 0) || Number.isNaN(x)) { left++; continue; } if (!lim && V.length < 5000) V.push(g); if (!by.has(id)) by.set(id, []); by.get(id).push({ t: x, g, lim, s: Number.isFinite(s) ? s : NaN });
    }
    if (badTime > 0.05 * t.rows.length) return no(`${badTime.toLocaleString('en')} times could not be read. Write them as 2026-11-01 08:05`); if (!by.size) return no('no row has a person, a time and a glucose value'); V.sort((a, b) => a - b); const mmol = V.length > 0 && quant(V, 0.5) < 30, all = [...by].map(([id, R]) => person(id, R.map(r => ({ t: r.t, s: r.s, g: Math.min(401, Math.max(39, r.lim ? r.g : mmol ? r.g * 18.0156 : r.g)) })))), P = all.filter(p => p.u.length), lows = P.reduce((n, p) => n + p.ev.length, 0), blank = all.reduce((n, p) => n + p.blank, 0);
    if (P.length < MIN.people || lows < MIN.lows) return no(`too few to judge: ${P.length} people and ${lows} lows with a score before them. At least ${MIN.people} people and ${MIN.lows} lows are needed${blank ? `. The score is missing at ${blank.toLocaleString('en')} times when a warning was due` : ''}`);
    let same = true, prob = true; const first = P[0].s.model[0]; for (const p of P) for (const s of p.s.model) { if (s !== first) same = false; if (s < 0 || s > 1) prob = false; } if (same) return no('the score is the same in every row'); return { P, left, blank, lows, mmol, prob, unused: all.length - P.length };
  }

  function test(d, seed = 1) {
    const { P } = d, nP = P.length, cut = cuts(P), T = {}, N = P.map(p => p.u.length), E = P.map(p => p.ev.length), al = P.map(p => judge(p, p.s.alarm, -80 + 1e-6)); // below 80, not at 80
    for (const k of ['model', 'trend', 'early']) { const c = cut(k); T[k] = { c, by: P.map(p => { const v = new Float64Array(3 * c.length); c.forEach((x, i) => v.set(judge(p, p.s[k], x), 3 * i)); return v; }) }; }
    const past = d.prob ? P.map(record) : null, sum = (v, w) => { let s = 0; for (const i of w) s += v[i]; return s; };
    const stat = w => {
      const n = sum(N, w), e = sum(E, w), day = n / DAY, f80 = w.reduce((s, i) => s + al[i][1], 0) / day, o = { f80, alarm: w.reduce((s, i) => s + al[i][0], 0) / e, C: {}, F: {}, E: {} };
      for (const k of ['model', 'trend', 'early']) { const m = T[k].c.length, v = new Float64Array(3 * m); for (const i of w) { const b = T[k].by[i]; for (let j = 0; j < 3 * m; j++) v[j] += b[j]; } o.C[k] = T[k].c.map((_, j) => v[3 * j] / e); o.F[k] = T[k].c.map((_, j) => v[3 * j + 1] / day); o.E[k] = T[k].c.map((_, j) => v[3 * j + 2] / e); o[k] = at(o.C[k], o.F[k], f80); }
      o.gain = o.model - o.trend; o.over80 = o.model - o.alarm; o.trend80 = o.trend - o.alarm; o.earlyModel = at(o.E.model, o.F.model, f80); o.earlyTrend = at(o.E.early, o.F.early, f80); o.earlyGain = o.earlyModel - o.earlyTrend;
      if (past) { const r = k => w.reduce((s, i) => s + past[i][k], 0); o.oe = r('Y') / r('S'); o.oeWeek = r('y') / r('s'); o.oeOwn = r('y') / r('own'); } return o;
    };
    const one = P.map((_, i) => i), rnd = A.rng(seed), s = stat(one), boot = Array.from({ length: 1000 }, () => stat(one.map(() => Math.floor(rnd() * nP)))), est = k => { const v = boot.map(b => b[k]).filter(Number.isFinite).sort((a, b) => a - b); return { est: s[k], ci: v.length < 900 ? [NaN, NaN] : [quant(v, 0.025), quant(v, 0.975)] }; };
    const near = k => { const j = s.F[k].reduce((b, f, i) => (Math.abs(f - s.f80) < Math.abs(s.F[k][b] - s.f80) ? i : b), 0), L = []; P.forEach(p => judge(p, p.s[k], T[k].c[j], L)); L.sort((a, b) => a - b); return { cut: T[k].c[j], minutes: L.length ? quant(L, 0.5) : NaN }; };
    const rows = []; P.forEach(p => p.u.forEach((_, j) => rows.push({ p: p.s.model[j], y: p.y[j] }))); rows.sort((a, b) => b.p - a.p); const g = est('gain'), out = { people: nP, lows: d.lows, points: rows.length, days: rows.length / DAY, falseAlerts: est('f80'), alarm: est('alarm'), trend: est('trend'), model: est('model'), gain: g, over80: est('over80'), trend80: est('trend80'), earlyModel: est('earlyModel'), earlyTrend: est('earlyTrend'), earlyGain: est('earlyGain'), auc: A.auc(rows), at: near('model'), few: nP < 20 || d.lows < 100 };
    out.leak = out.auc > 0.99; out.warn = !Number.isFinite(g.ci[0]) ? 'Unclear' : g.ci[0] > 0 ? (g.est >= USEFUL ? 'Better' : 'Little') : g.ci[1] < 0 ? 'Worse' : g.ci[1] < USEFUL ? 'Same' : 'Unclear';
    out.trendMinutes = near('trend').minutes; const X = Array.from({ length: 31 }, (_, i) => i / 10); out.curve = X.map(x => ({ x, model: at(s.C.model, s.F.model, x), trend: at(s.C.trend, s.F.trend, x), ok: x >= Math.max(Math.min(...s.F.model), Math.min(...s.F.trend)) && x <= Math.min(Math.max(...s.F.model), Math.max(...s.F.trend)) })).filter(c => c.ok);
    if (past) {
      const oe = est('oe'), right = c => (!Number.isFinite(c.ci[0]) ? 'Unclear' : c.ci[0] >= A.LO && c.ci[1] <= A.HI ? 'Yes' : c.ci[1] < A.LO ? 'High' : c.ci[0] > A.HI ? 'Low' : c.ci[1] < 1 ? 'RunsHigh' : c.ci[0] > 1 ? 'RunsLow' : 'Unclear'), big = past.filter(q => q.s >= 5), share = k => big.filter(q => { const r = (q.y + 0.5) / (q[k] + 0.5); return r >= A.LO && r <= A.HI; }).length / big.length;
      out.risk = { oe, right: right(oe), week: big.length >= MIN.people ? { people: big.length, before: est('oeWeek'), after: est('oeOwn'), right: right(est('oeOwn')), shareBefore: share('s'), shareAfter: share('own') } : null };
    } return out;
  }
  // The risk times (lows seen + 10) / (lows expected + 10) in this person's own past: from day 8, after 288 points, only outcomes already known. Nothing is fitted.
  function record(p) {
    const r = p.s.model, o = { Y: 0, S: 0, y: 0, s: 0, own: 0 }; let O = 0, E = 0, M = 0;
    p.u.forEach((i, j) => { while (p.u[M] <= i - 2) { O += p.y[M]; E += r[M]; M++; } o.Y += p.y[j]; o.S += r[j]; if (i >= WAIT && M >= NEED) { o.y += p.y[j]; o.s += r[j]; o.own += Math.min(0.999, r[j] * (O + K) / (E + K)); } }); return o;
  }
  const WORD = { Better: 'Yes, clearly', Little: 'Yes, but by less than 5 points', Same: 'No useful advantage', Worse: 'No: the trend alert catches more', Unclear: 'Not clear yet' };
  const TITLE = { Better: 'It beats a simple trend alert in these people', Little: 'It beats a simple trend alert, but only a little', Same: 'A simple trend alert does as well', Worse: 'A simple trend alert does better', Unclear: 'Not enough data to say it beats a trend alert' };
  const pc = x => `${(100 * x).toFixed(1)}%`, pts = x => `${x >= 0 ? '+' : '−'}${Math.abs(100 * x).toFixed(1)}`, f2 = x => (Number.isFinite(x) ? x.toFixed(2) : 'n/a'), iv = (x, f) => `${f(x.est)} (95% CI ${f(x.ci[0])} to ${f(x.ci[1])})`;
  function report(c, info) {
    const w = c.risk?.week;
    return `# Low-glucose warning test${info.demo ? ' (SYNTHETIC DEMO, invented data)' : ''}\n\nMade with GlucoSentinel on ${info.date}. Research use. Totals only, no rows of the file.\n\n## Data\n${c.people} people, ${c.lows} lows, ${Math.round(c.days)} days of decision points (first ${DAYS} days of each person). ${info.left} rows had no readable person, time or glucose. ${info.blank} decision points had no score and were left out for every method.${info.unused ? ` ${info.unused} people had no usable decision point.` : ''}${c.few ? ' Fewer than 20 people or 100 lows: treat all results as unstable.' : ''}${c.leak ? ' AUROC above 0.99: check whether the score uses later readings.' : ''}\n\n## Lows caught at the same number of false alerts\nFalse alerts of the 80 mg/dL alarm: ${iv(c.falseAlerts, f2)} per 24 hours.\n\n| Method | Lows caught (95% CI) |\n|---|---|\n| Alarm below 80 mg/dL | ${iv(c.alarm, pc)} |\n| Trend alert, last 15-minute change continued for ${AHEAD} minutes | ${iv(c.trend, pc)} |\n| This model | ${iv(c.model, pc)} |\n\n- Model minus trend alert: ${iv(c.gain, pts)} percentage points. ${TITLE[c.warn]}.\n- Model minus alarm: ${iv(c.over80, pts)} points. Trend alert minus alarm: ${iv(c.trend80, pts)} points.\n- Lows flagged at least 30 minutes ahead: model ${iv(c.earlyModel, pc)}, trend alert set for early notice (${EARLY} minutes) ${iv(c.earlyTrend, pc)}. Difference: ${iv(c.earlyGain, pts)} points.\n- Median warning time of the lows caught: model ${Math.round(c.at.minutes)} minutes, trend alert ${Math.round(c.trendMinutes)} minutes.\n- AUROC: ${f2(c.auc)}\n\n## Risk figures\n${c.risk ? `- Observed / expected, low within 30 minutes: ${iv(c.risk.oe, f2)}. Within 0.80 to 1.25: ${A.WORD.right[c.risk.right]}.\n${w ? `- From day 8, as given: ${iv(w.before, f2)}. After adjusting to each person’s own earlier record: ${iv(w.after, f2)}.\n- People within 0.80 to 1.25: ${Math.round(100 * w.shareBefore)}% as given, ${Math.round(100 * w.shareAfter)}% adjusted (${w.people} people with at least five expected lows). This adjustment was not part of the model; using it needs its own test in new people.` : '- The own-record adjustment was not checked: fewer than 10 people have a long enough record.'}` : 'Not checked: the score is not between 0 and 1.'}\n\n## Definitions\nReadings in 15-minute slots, gaps not filled. A decision point has eight earlier and two later readings and glucose of at least 70 mg/dL. A low is two or more readings in a row below 70 mg/dL. It is caught by an alert 15 to 60 minutes before. Alerts at most 30 minutes apart are one episode; it is false if no reading is below 70 from its start to 60 minutes after its last alert. Intervals resample whole people 1,000 times. A difference of 5 points was set as useful before our own study began.\n\n## What this test cannot show\n- Whether these people were new to the model. If they helped to build or tune it, every figure is too good.\n- Whether the score used only readings up to its own time.\n- How a commercial alert would do. The trend alert is a simple imitation.\n- Whether anyone has fewer lows with the warning. That needs a prospective trial. Lows that people prevented count as false alerts here.\n`;
  }
  // Invented people and an invented model: the two-number risk with its figures doubled. It should tie with the trend alert and run too high.
  function demo(GS, WN) {
    const out = ['patient,time,glucose,predicted_risk']; for (let k = 0; k < 24; k++) { const R = GS.simulate(14, 100 + k).filter((r, i) => i % 3 === 0), t0 = Date.UTC(2026, 0, 1); R.forEach((r, i) => { const s = i ? Math.min(0.99, 2 * WN.risk(r.g, R[i - 1].g)) : NaN; out.push(`demo${k + 1},${new Date(t0 + i * 900000).toISOString().slice(0, 16).replace('T', ' ')},${Math.round(r.g)},${s >= 0 ? s.toFixed(4) : ''}`); }); } return out.join('\n');
  }
  const api = { guess, read, test, report, demo, stamp, WORD, TITLE }; if (typeof module !== 'undefined') module.exports = api; else root.BN = api;
})(typeof window !== 'undefined' ? window : globalThis);
