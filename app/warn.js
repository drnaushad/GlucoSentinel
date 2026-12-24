/* Low-glucose warning from two numbers: glucose now and its change over the last 15 min. No training on the patient, no AI at run time.
   Coefficients and risk grid: results/frozen-models.json and transport-extra.json (DiaData, type 1 diabetes). Method: docs/ANALYSIS_PLAN.md,
   scripts/transport.py; slots, decision points, events and false alerts are defined identically there and checked against it in tests. */
(function (root) {
  const B0 = 2.387507915496826, B = [-9.438979148864746, 0.789357602596283, -0.5626437067985535, -0.07426530122756958];
  const GRID = { glucose: [70, 80, 90, 100, 110, 120, 140, 160, 180], change: ["fell 45+", "fell 30-44", "fell 15-29", "steady", "rose 15+"], risk: [[0.6053, 0.6562, 0.5757, 0.2996, 0.1395], [0.5395, 0.4538, 0.3978, 0.1024, 0.0644], [0.4118, 0.3628, 0.2253, 0.0348, 0.0254], [0.3265, 0.2373, 0.1095, 0.0141, 0.0173], [0.2604, 0.1288, 0.0572, 0.0068, 0.007], [0.1617, 0.0685, 0.0164, 0.0023, 0.0029], [0.0607, 0.0323, 0.0064, 0.001, 0.0013], [0.0557, 0.0145, 0.0022, 0.0007, 0.0012], [0.0052, 0.001, 0.0003, 0.0001, 0.0002]] };
  const LOW = 70, DAY = 96, sig = z => 1 / (1 + Math.exp(-z));
  const risk = (now, prev) => sig(B0 + B[0] * now / 100 + B[1] * Math.log(now) + B[2] * (now - prev) / 10 + B[3] * now * (now - prev) / 1000);
  const next = (now, prev) => 2 * now - prev; // the same fall again
  const cell = (now, prev) => { const d = prev - now; let i = GRID.glucose.length - 1; while (i > 0 && now < GRID.glucose[i]) i--; return [i, d >= 45 ? 0 : d >= 30 ? 1 : d >= 15 ? 2 : d > -15 ? 3 : 4]; };

  // Readings -> 15-min slots: centre 5-min bin, else the earlier neighbour, else the later. Gaps stay empty.
  // Values outside the sensor's range count as the limit, never as missing: a reading of 35 is a low, not a gap. (The study plan dropped them; see README.)
  const clip = g => Math.min(401, Math.max(39, g));
  function slots(rs) {
    const m = new Map();
    for (const r of rs) { if (!(r.g > 0)) continue; const t = Math.round(r.t / 300000), s = Math.floor((t + 1) / 3), p = [1, 0, 2][(((t + 1) % 3) + 3) % 3], o = m.get(s); if (!o || p < o.p) m.set(s, { p, g: clip(r.g) }); }
    const k = [...m.keys()].sort((a, b) => a - b), a = Array(k.length ? k[k.length - 1] - k[0] + 1 : 0).fill(NaN); k.forEach(s => (a[s - k[0]] = m.get(s).g)); return { a, first: k[0] };
  }
  // One record: how often lows followed, how often they were expected, and what two alarms would have done.
  function scan(rs) {
    const { a } = slots(rs), n = a.length, low = a.map(g => g < LOW), dp = Array(n).fill(false); let run = 0, points = 0, lows = 0, expected = 0;
    for (let i = 0; i < n; i++) { run = Number.isNaN(a[i]) ? 0 : run + 1; if (run >= 11 && a[i - 2] >= LOW) { const j = i - 2; dp[j] = true; points++; lows += low[j + 1] || low[j + 2]; expected += risk(a[j], a[j - 1]); } }
    const ev = []; for (let i = 5; i < n - 1; i++) if (low[i] && low[i + 1] && !low[i - 1] && dp[i - 1] && dp[i - 2]) ev.push(i);
    const judge = f => {
      const al = dp.map((d, i) => d && f(a[i], a[i - 1])), caught = ev.filter(i => al[i - 1] || al[i - 2] || al[i - 3] || al[i - 4]).length; let fa = 0;
      for (let i = 0; i < n; i++) if (al[i] && !al[i - 1] && !al[i - 2]) { let e = i; for (let j = i + 1; j <= e + 2 && j < n; j++) if (al[j]) e = j; if (!low.slice(i + 1, e + 5).some(Boolean)) fa++; }
      return { caught, false: fa };
    };
    return { points, days: points / DAY, lows, expected, events: ev.length, at80: judge(g => g < 80), fall: judge((g, p) => next(g, p) < LOW) };
  }
  function now(rs) {
    // Always the latest reading itself (a LibreView scan can be newer than the last stored value) and the one nearest to 15 min before it, not the slot centres: those can be 5 min old.
    const L = rs.latest || rs[rs.length - 1]; if (!L || !(L.g > 0)) return null; const want = L.t - 900000, R = rs.slice(-30).filter(r => r.g > 0 && r.t < L.t); let q = R.filter(r => Math.abs(r.t - want) <= 330000).sort((x, y) => Math.abs(x.t - want) - Math.abs(y.t - want))[0];
    // A scan 6 to 9 min after a stored value has no reading near 15 min before it, only one on each side: read the value off the line between them. Never across a gap.
    const a = R.filter(r => r.t < want).pop(), b = R.find(r => r.t > want), est = !q && !!a && !!b && b.t - a.t <= 990000; if (est) q = { g: a.g + (b.g - a.g) * (want - a.t) / (b.t - a.t) };
    if (L.g < LOW) return { t: L.t, now: L.g, prev: q ? q.g : NaN, low: true, alert: true }; if (!q) return null; const g = clip(L.g), p = clip(q.g);
    return { t: L.t, now: L.g, prev: q.g, est, change: g - p, next: next(g, p), risk: risk(g, p), low: false, alert: next(g, p) < LOW, cell: cell(g, p) };
  }
  /* The same risk with the person's own past added: lows that followed their earlier readings against lows expected. Constants: results/frozen-own-record.json, frozen and
     confirmed in four studies (osf.io/mkwnj, results/stage3.json). As tested: a week of record, 288 earlier points, at most 42 days back. It changes the figure only, never an alert. */
  const OWN = { k: 10, a: 0.005644016768198569, b: 1.0008647627448048, c: 1.2522754461404724 };
  function own(rs, w) {
    if (!w || w.low) return null; const R = rs.filter(r => r.g > 0 && r.t <= w.t && r.t > w.t - 42 * 864e5); if (!R.length || w.t - R[0].t < 7 * 864e5) return null; const s = scan(R); if (s.points < 288) return null;
    return { risk: sig(OWN.a + OWN.b * Math.log(w.risk / (1 - w.risk)) + OWN.c * Math.log((s.lows + OWN.k) / (s.expected + OWN.k))), days: Math.floor((w.t - R[0].t) / 864e5), points: s.points, lows: s.lows, expected: s.expected };
  }
  // A clinic's own records: are the risks right here? Range 0.80-1.25 and 20 patients x 14 days come from the analysis plan and its result.
  function clinic(S, B = 1000) {
    const sum = k => S.reduce((t, s) => t + (typeof k === 'function' ? k(s) : s[k]), 0), oe = L => L.reduce((t, s) => t + s.lows, 0) / L.reduce((t, s) => t + s.expected, 0);
    let x = 1; const rnd = () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296, v = Array.from({ length: B }, () => oe(S.map(() => S[Math.floor(rnd() * S.length)]))).sort((a, b) => a - b), long = S.filter(s => s.days >= 9.8).length;
    const lg = v.filter(x => x > 0).map(Math.log), mu = lg.reduce((t, x) => t + x, 0) / lg.length, se = Math.sqrt(lg.reduce((t, x) => t + (x - mu) ** 2, 0) / lg.length); // spread of log(O/E), for combining clinics
    const o = oe(S), ci = [v[Math.floor(0.025 * B)], v[Math.floor(0.975 * B)]], days = sum('days'), E = sum('events'), r = k => ({ caught: sum(s => s[k].caught) / E, false24: sum(s => s[k].false) / days });
    return { patients: S.length, long, days, events: E, oe: o, ci, se, lows: sum('lows'), expected: sum('expected'), verdict: long < 20 ? 'TooFew' : ci[0] >= 0.8 && ci[1] <= 1.25 ? 'Holds' : ci[1] < 0.8 || ci[0] > 1.25 ? 'Wrong' : 'Unclear', at80: r('at80'), fall: r('fall') };
  }
  /* Several clinics together without moving any patient data: each saves totals only, never names, dates of readings or glucose values. Under 20 long records nothing
     is saved: too few to judge, and totals of a handful of people could point to one of them. */
  const KIND = 'GlucoSentinel clinic summary', NUM = ['patients', 'days', 'events', 'lows', 'expected', 'oe', 'se'];
  function summary(c, name, date) {
    if (c.verdict === 'TooFew') throw new Error('at least 20 records of about 14 days are needed'); if (!name.trim()) throw new Error('give the clinic a name'); const r = (x, d) => +x.toFixed(d), arm = a => ({ caught: r(a.caught, 4), false24: r(a.false24, 4) });
    return { kind: KIND, version: 1, clinic: name.trim(), date, patients: c.patients, days: r(c.days, 1), events: c.events, lows: c.lows, expected: r(c.expected, 2), oe: r(c.oe, 5), se: r(c.se, 5), at80: arm(c.at80), fall: arm(c.fall) };
  }
  function readSummary(text) {
    let x; try { x = JSON.parse(text); } catch { throw new Error('it is not a clinic summary'); } if (x?.kind !== KIND || x.version !== 1) throw new Error('it is not a clinic summary');
    if (!(typeof x.clinic === 'string' && x.clinic.trim() && /^\d{4}-\d\d-\d\d$/.test(x.date) && NUM.every(k => Number.isFinite(x[k]) && x[k] > 0) && x.patients >= 20 && x.lows <= x.days * DAY + 1 && Math.abs(x.oe - x.lows / x.expected) < 0.01 * x.oe)) throw new Error('its numbers do not fit together'); return x;
  }
  // One row per clinic (its newest summary); older ones show drift. meta = MX.meta (REML, Hartung-Knapp). The prediction range is for the next clinic; limits as in clinic().
  function many(L, meta) {
    const by = new Map(); for (const x of [...L].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) { const k = x.clinic.trim().toLowerCase(), o = by.get(k); by.set(k, { ...x, first: o ? o.first : x, n: o ? o.n + 1 : 1 }); }
    const R = [...by.values()].map(x => ({ ...x, lo: x.oe * Math.exp(-1.96 * x.se), hi: x.oe * Math.exp(1.96 * x.se), drift: x.n > 1 && x.first.date !== x.date ? { from: x.first.oe, since: x.first.date, clear: Math.abs(Math.log(x.oe / x.first.oe)) > 1.96 * Math.hypot(x.se, x.first.se) } : null })), out = { rows: R, k: R.length, patients: R.reduce((t, x) => t + x.patients, 0), off: R.filter(x => x.hi < 0.8 || x.lo > 1.25) };
    if (R.length < 3) return { ...out, verdict: 'TooFew' }; const m = meta(R.map(x => Math.log(x.oe)), R.map(x => Math.max(1e-6, x.se ** 2))), e = Math.exp, pi = [e(m.piLo), e(m.piHi)], ci = [e(m.lo), e(m.hi)];
    return { ...out, oe: e(m.est), ci, pi, verdict: pi[0] >= 0.8 && pi[1] <= 1.25 ? 'Holds' : ci[1] < 0.8 || ci[0] > 1.25 ? 'Wrong' : 'Varies' };
  }
  const api = { risk, next, now, own, OWN, cell, scan, clinic, summary, readSummary, many, slots, GRID };
  if (typeof module !== 'undefined') module.exports = api; else root.WN = api;
})(typeof window !== 'undefined' ? window : globalThis);
