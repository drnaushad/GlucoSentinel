/* GlucoSentinel core — CGM consensus metrics + conformal glucose forecaster.
   Pure functions, no deps. Runs in browser (window.GS) and Node (require). */
(function (root) {
  'use strict';
  const MMOL = 18.0156, MIN = 60000;

  const sum = a => a.reduce((s, x) => s + x, 0);
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  function quantile(arr, p) {
    if (!arr.length) return NaN;
    const s = [...arr].sort((a, b) => a - b), i = (s.length - 1) * p, lo = Math.floor(i);
    return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
  }

  /* Reading a file. Any CSV with a date-and-time column and a glucose column, in any language: the exports of Dexcom Clarity, LibreView, Glooko and CareLink and
     plain time,glucose files. Columns are recognised by what they hold: a time cell has a date and a clock time, a glucose header names glucose or its unit, and
     the sensor's column is the one with the most readings. If that finds nothing the file is refused; it is never guessed at. */
  const GLU = /gl[uüyi][ck]|sgv|cgm|\bbg|zucker|혈당|포도당|글루코스|血糖|葡萄糖|グルコース|mg\s*\/\s*d?l|mmol/, NOTG = /\/\s*min|\brate\b|[kc]h?[eé]to|target|alert|insulin|isig|[ck]alib|predict/;
  const HIST = /hist|verlauf|storic/, SCAN = /s[ck]an|num.ris|digitali|analis/;
  // "Low" and "High", as sensors and translated exports write them. Kept as 39 and 401: dropping them would hide the deepest lows.
  const LO = /^(<|lo(w)?$|nied|tief|bas(s[eoa])?$|baj|baix|laag|l[åa]g|lav|matala|nisk|n[ií]zk|d[üu][şs][üu]k|낮|저|低)/i, HI = /^(>|hi(gh)?$|hoch|haut|[ée]lev|alt[oa]|hoog|h[öo]g|h[øo][yj]|korkea|wysok|vysok|y[üu]ksek|높|고|高)/i;
  const value = v => (LO.test(v) ? 39 : HI.test(v) ? 401 : /^\d+([.,]\d+)?(\s*m(g|mol).*)?$/i.test(v) ? parseFloat(v.replace(',', '.')) : NaN);
  const YMD = /^(\d{4})[-/.年]\s*(\d{1,2})[-/.月]\s*(\d{1,2})[.日]?[ T,]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?(.*)$/, DMY = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})[ T,]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?(.*)$/;
  // Date and clock time -> ms, local time unless the text names a zone. NaN without a clock time: Date.parse alone accepts "1" as a date.
  function stamp(s, dayFirst) {
    s = s.replace(/(오전|上午|午前)\s*([\d:]+)/, '$2 am').replace(/(오후|下午|午後)\s*([\d:]+)/, '$2 pm');
    let m = YMD.exec(s), y, mo, d;
    if (m) { if (/^(\.\d+)?\s*(z|[+-]\d\d:?\d\d)$/i.test(m[7])) return Date.parse(s.replace(' ', 'T')); [, y, mo, d] = m; }
    else if ((m = DMY.exec(s))) { [y, mo, d] = dayFirst ? [m[3], m[2], m[1]] : [m[3], m[1], m[2]]; if (y.length < 3) y = 2000 + +y; }
    else return /\d:\d\d/.test(s) && /\b\d{4}\b/.test(s) ? Date.parse(s) : NaN;
    const ap = /^\s*([ap])/i.exec(m[7]), h = ap ? (m[4] % 12) + (/p/i.test(ap[1]) ? 12 : 0) : +m[4];
    return mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 ? NaN : new Date(+y, mo - 1, +d, h, +m[5], +(m[6] || 0)).getTime();
  }
  const isTime = s => isFinite(stamp(s, false)) || isFinite(stamp(s, true)), isDate = s => /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.](\d{4}|\d{2}))\.?$/.test(s), isClock = s => /^\d{1,2}:\d{2}(:\d{2})?(\s*[ap]\.?\s?m\.?)?$/i.test(s), isEpoch = s => /^[1-4]\d{9}(\d{3})?$/.test(s);
  const cut = (l, d) => { if (!l.includes('"')) return l.split(d).map(x => x.trim()); const c = []; let v = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === d && !q) { c.push(v.trim()); v = ''; } else v += ch; } c.push(v.trim()); return c; };
  const delim = l => [';', '\t', ','].find(d => cut(l, d).length > 1) || ',';

  // Which rows and columns hold the readings: { R: rows, gi: glucose, si: scan (LibreView), when: row -> time text }, or null.
  function layout(lines) {
    const by = {}, table = d => (by[d] ??= lines.map(l => cut(l, d))), head = lines.slice(0, 40).map(l => cut(l.toLowerCase(), delim(l)));
    const clock = S => { // the first column where most sampled cells are a time; else a date column with a clock column; else Unix time
      const most = f => { let b = -1, n = S.length / 2; for (let i = 0; i < S[0].length; i++) { const k = S.filter(r => f(r[i] || '')).length; if (k > n) { n = k; b = i; } } return b; }, t = most(isTime); if (t >= 0) return r => r[t] || '';
      const a = most(isDate), c = most(isClock); if (a >= 0 && c >= 0) return r => `${r[a]} ${r[c]}`; const e = most(isEpoch); return e >= 0 && (r => r[e] || '');
    };
    const sample = R => R.filter((_, i) => i % Math.ceil(R.length / 200) === 0), ok = (r, i) => value(r[i] || '') > 0;
    for (const name of [GLU, /^((sensor|cgm)[ _])?(value|reading|level)s?$/]) for (const [h, H] of head.entries()) {
      const C = H.map((x, i) => i).filter(i => name.test(H[i]) && !NOTG.test(H[i])); if (H.length < 2 || !C.length) continue;
      let R = table(delim(lines[h])).slice(h + 1); if (R.some(r => r.includes('EGV'))) R = R.filter(r => r.includes('EGV')); // Dexcom: sensor rows, not calibrations or alert settings
      const g = C.map(i => ({ i, n: R.filter(r => ok(r, i)).length, p: HIST.test(H[i]) || /sensor/.test(H[i]) })).filter(c => c.n).sort((a, b) => b.p - a.p || b.n - a.n)[0]; if (!g) continue;
      const when = clock(sample(R.filter(r => ok(r, g.i)))); if (when) return { people: people(H, R.filter(r => ok(r, g.i))), R, gi: g.i, si: HIST.test(H[g.i]) ? C.find(i => i !== g.i && SCAN.test(H[i])) ?? -1 : -1, when };
    }
    const T = table(delim(lines[0] || '')), pair = i => r => r.length === 2 && ok(r, i) && isTime(r[1 - i]), gi = [1, 0].find(i => T.length > 1 && pair(i)(T[0]) && T.filter(pair(i)).length > 0.9 * T.length); // no header at all: only if the file is nothing but time and glucose. A header that names something else (heart rate, weight) is refused.
    return gi === undefined ? null : { R: T, gi, si: -1, when: r => r[1 - gi] };
  }
  // Several people in one file must never become one record. A person column counts if two or more of its values have 12 readings or more; a plain "id" may number the rows instead.
  function people(H, R) { let most = 1; H.forEach((h, i) => { if (!/^(patient|subject|person|participant)s?([ _.-]*(id|no|nr|number|code|name))?$|^(pt|p|usu)?[ _.-]?id$/.test(h)) return; const n = new Map(); for (const r of R) if (r[i]) n.set(r[i], (n.get(r[i]) || 0) + 1); most = Math.max(most, [...n.values()].filter(k => k >= 12).length); }); return most; }
  function parseCSV(text) {
    const L = layout(text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim())); if (!L) return Object.assign([], { unit: 'mg/dL', skipped: 0 });
    if (L.people > 1) return Object.assign([], { unit: 'mg/dL', skipped: 0, problem: `it holds readings of ${L.people} people. Save one file for each person` });
    const raw = L.R.filter(r => r[L.gi] || r[L.si]).map(r => ({ s: L.when(r), v: r[L.gi] || r[L.si], scan: !r[L.gi] }));
    // Day-first or month-first: the order that exists for every row; if both do, the one that keeps the record together; within a single day, day-first if written 02-11-2026 00:05 (month-first exports use am/pm or 2/11/2026 0:05).
    const read = dayFirst => { let bad = 0, a = Infinity, b = -Infinity; const t = raw.map(r => { const v = isEpoch(r.s) ? +r.s * (r.s.length === 10 ? 1000 : 1) : stamp(r.s, dayFirst); isFinite(v) ? (a = Math.min(a, v), b = Math.max(b, v)) : bad++; return v; }); return { t, bad, span: b - a }; };
    let D = read(false); if (raw.some(r => DMY.test(r.s))) { const E = read(true); if (E.bad < D.bad || (E.bad === D.bad && (E.span < D.span || (E.span === D.span && raw.every(r => /\.|^\d\d[-/]\d\d[-/]\d+ \d\d:\d\d(:\d\d)?$/.test(r.s)))))) D = E; }
    let out = [], skipped = 0; // skipped: a time without a readable value, or a value without a time. A row with neither is a repeated header.
    raw.forEach((r, i) => { const g = value(r.v), t = isFinite(D.t[i]); if (t && g > 0) out.push({ t: D.t[i], g, lim: LO.test(r.v) || HI.test(r.v), scan: r.scan }); else if (t || g > 0) skipped++; });
    const num = out.filter(r => !r.lim), unit = num.length && quantile(num.map(r => r.g), 0.5) < 30 ? 'mmol/L' : 'mg/dL';
    if (unit === 'mmol/L') for (const r of num) r.g *= MMOL;
    out.sort((a, b) => a.t - b.t || b.g - a.g); // at the same minute the lower reading is the one kept
    /* No sensor reads under 20 or over 600 mg/dL. Some exports write "Low" and "High" as such a number (Glooko: 0.1 and 111.1 mmol/L); others use small numbers as
       sensor error codes. The readings around it tell which: next to a low it is a low, next to a high a high, otherwise it is left out and counted. */
    for (const S of [out, [...out].reverse()]) { let p; for (const r of S) { if (r.g < 20 && p < 80) r.g = 39; else if (r.g > 600 && p >= 300) r.g = 401; if (r.g >= 20 && r.g <= 600) p = r.g; } }
    skipped += out.length; out = out.filter(r => r.g >= 20 && r.g <= 600); skipped -= out.length; const pack = r => ({ t: r.t, g: r.g }), kept = thin(out.filter(r => !r.scan).map(pack)), scan = out.filter(r => r.scan).pop();
    // LibreView stores a value every 15 min and, in another column, each scan. A scan after the last stored value is the latest reading.
    if (scan && kept.length && scan.t > kept[kept.length - 1].t) kept.latest = pack(scan);
    return Object.assign(kept, { unit, skipped });
  }
  // Readings closer together than a sensor makes them (two receivers, 1-minute data, the repeated hour when clocks go back) would count twice. Thinned backwards, so the newest always stays.
  function thin(rs) {
    const d = rs.slice(1, 4001).map((r, i) => r.t - rs[i].t).filter(x => x > 0), min = (d.length && quantile(d, 0.5) < 4 * MIN ? 4.5 : 2.5) * MIN;
    let next = Infinity; return [...rs].reverse().filter(r => next - r.t >= min && (next = r.t, true)).reverse();
  }
  const gap = rs => { const d = []; for (let i = Math.max(1, rs.length - 300); i < rs.length; i++) d.push((rs[i].t - rs[i - 1].t) / MIN); return quantile(d, 0.5); }; // median minutes between the latest readings
  // Why a file cannot be used, or ''. Fingersticks are refused: four a day would otherwise pass for a well-worn sensor.
  const problem = rs => rs.problem || (rs.length < 2 ? 'no date, time and glucose columns found' : gap(rs) > 30 ? `about ${Math.max(1, Math.round(1440 / gap(rs)))} readings a day, so it is not a continuous sensor record` : '');
  // Bytes -> text. Spreadsheet programs save "Unicode text" as UTF-16.
  const decode = buf => { const b = new Uint8Array(buf); return new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8').decode(b); };
  // The most recent `days` of a record, ending at its last reading.
  const recent = (rs, days) => { if (!rs.length) return rs; const e = rs[rs.length - 1].t; return rs.filter(r => r.t > e - days * 1440 * MIN); };

  // OhioT1DM XML (Marling & Bunescu 2020): <glucose_level><event ts="DD-MM-YYYY HH:MM:SS" value="mg/dL"/>
  function parseOhioXML(text) {
    const block = (text.match(/<glucose_level>([\s\S]*?)<\/glucose_level>/) || [])[1] || '';
    const out = [];
    for (const m of block.matchAll(/<event\s+ts="(\d+)-(\d+)-(\d+) (\d+):(\d+):(\d+)"\s+value="([\d.]+)"/g)) {
      const [d, mo, y, H, M, S, v] = m.slice(1).map(Number);
      out.push({ t: new Date(y, mo - 1, d, H, M, S).getTime(), g: v });
    }
    out.sort((p, q) => p.t - q.t);
    out.unit = 'mg/dL';
    out.id = (text.match(/<patient\s+id="(\d+)"/) || [])[1];
    return out;
  }

  // Hypoglycaemia events (ATTD 2019): ≥15 min below threshold; ends after ≥15 min at/above it.
  function events(rs, thr, step) {
    const runs = [];
    let cur = null;
    for (let i = 0; i < rs.length; i++) {
      const gap = i && rs[i].t - rs[i - 1].t > 2 * step * MIN;
      if (rs[i].g < thr && !gap) {
        if (cur) cur.end = rs[i].t; else cur = { start: rs[i].t, end: rs[i].t, nadir: rs[i].g };
        cur.nadir = Math.min(cur.nadir, rs[i].g);
      } else {
        if (cur) runs.push(cur);
        cur = rs[i].g < thr ? { start: rs[i].t, end: rs[i].t, nadir: rs[i].g } : null;
      }
    }
    if (cur) runs.push(cur);
    const merged = [];
    for (const r of runs) {
      const p = merged[merged.length - 1];
      if (p && r.start - p.end <= 15 * MIN) { p.end = r.end; p.nadir = Math.min(p.nadir, r.nadir); } else merged.push({ ...r });
    }
    return merged.filter(r => r.end - r.start + step * MIN >= 15 * MIN);
  }

  // International Consensus on Time in Range (Battelino, Diabetes Care 2019) + GRI (Klonoff 2023).
  // Sampling interval in minutes, from the latest readings (median gap; near a multiple of 5 it is that multiple): 5 for Dexcom/Medtronic, 15 for FreeStyle Libre.
  // Never above 15: no sensor stores readings further apart, so sparse data must show up as low wear and not as a slow sensor.
  function inferStep(rs) { const m = gap(rs), r5 = Math.round(m / 5) * 5; return !(m > 0) ? 5 : Math.min(15, Math.max(1, Math.abs(m - r5) <= 0.75 ? r5 : Math.round(m))); }
  /* A person who moves from a 15-minute to a 5-minute sensor has three times as many readings an hour afterwards. Counted as they are, the new sensor outvotes the old
     one, and 45 minutes of high glucose passes for 2 hours. Such a record is brought to 15 minutes before anything is counted. The forecast and the latest reading never use this. */
  function even(rs) {
    const D = new Map(); for (const r of rs) { const k = Math.floor(r.t / (1440 * MIN)); (D.get(k) || D.set(k, []).get(k)).push(r); }
    const slow = [...D.values()].filter(d => d.length >= 20).map(d => quantile(d.slice(1).map((r, i) => r.t - d[i].t), 0.1) >= 10 * MIN); // a day without close pairs: a 15-minute sensor, not a 5-minute one with gaps
    if (!slow.includes(true) || !slow.includes(false)) return { rs, step: inferStep(rs) };
    let last = -Infinity; return { rs: rs.filter(r => r.t - last >= 12.5 * MIN && (last = r.t, true)), step: 15 };
  }

  function metrics(rs, step) {
    if (!step) ({ rs, step } = even(rs));
    const g = rs.map(r => r.g), n = g.length;
    if (n < 2) return null;
    const mean = sum(g) / n;
    const sd = Math.sqrt(sum(g.map(x => (x - mean) ** 2)) / (n - 1));
    // Ranges use whole mg/dL: 10.0 mmol/L is 180.2 and belongs in range, 13.9 is 250.4 and is not above 250. Rounding the readings themselves would cost the forecaster accuracy.
    const w = g.map(Math.round), pct = f => 100 * w.filter(f).length / n;
    const vlow = pct(x => x < 54), low = pct(x => x >= 54 && x < 70), tir = pct(x => x >= 70 && x <= 180),
      high = pct(x => x > 180 && x <= 250), vhigh = pct(x => x > 250);
    const spanMin = (rs[n - 1].t - rs[0].t) / MIN + step;
    const hypoC = vlow + 0.8 * low, hyperC = vhigh + 0.5 * high, gri = Math.min(100, 3 * hypoC + 1.6 * hyperC);
    return {
      n, step, days: spanMin / 1440, wear: Math.min(100, 100 * n * step / spanMin),
      mean, sd, cv: 100 * sd / mean, gmi: 3.31 + 0.02392 * mean,
      vlow, low, tir, high, vhigh, hypoC, hyperC, gri, griZone: 'ABCDE'[Math.max(0, Math.ceil(Math.round(gri) / 20) - 1)], // A is 0-20, B 21-40, ... E 81-100
      l1: events(rs, 70, step), l2: events(rs, 54, step)
    };
  }

  // {70} marks a glucose value, so the page can show it in mg/dL or mmol/L.
  const say = (s, mmol = false) => s.replace(/\{(\d+)\}/g, (_, v) => (mmol ? (v / MMOL).toFixed(1) : v));
  const enough = M => M.days >= 13.5 && M.wear >= 70, prolonged = M => M.l2.filter(e => e.end - e.start + (M.step || 0) * MIN >= 120 * MIN).length;
  // Consensus targets for most adults with T1D/T2D. The consensus gives older or high-risk adults their own limits and none for time above 180.
  const LIMITS = strict => (strict ? { tbr: 1, vlow: 1, vhigh: 10, tir: 50 } : { tbr: 4, vlow: 1, vhigh: 5, tir: 70 });
  const targets = strict => { const L = LIMITS(strict); return TARGETS.filter(t => !strict || t.k !== 'tar').map(t => (strict && L[t.k] ? { ...t, goal: `${t.k === 'tir' ? '>' : '<'}${L[t.k]}%`, ok: m => (t.k === 'tir' ? m.tir > L.tir : (t.v ? t.v(m) : m[t.k]) < L[t.k]) } : t)); };
  const TARGETS = [
    { k: 'tir', label: 'Time in range {70}–{180}', ok: m => m.tir > 70, goal: '>70%' },
    { k: 'tbr', label: 'Time below {70}', ok: m => m.vlow + m.low < 4, goal: '<4%', v: m => m.vlow + m.low },
    { k: 'vlow', label: 'Time below {54}', ok: m => m.vlow < 1, goal: '<1%' },
    { k: 'tar', label: 'Time above {180}', ok: m => m.high + m.vhigh < 25, goal: '<25%', v: m => m.high + m.vhigh },
    { k: 'vhigh', label: 'Time above {250}', ok: m => m.vhigh < 5, goal: '<5%' },
    { k: 'cv', label: 'Glycaemic variability (CV)', ok: m => m.cv <= 36, goal: '≤36%' },
    { k: 'wear', label: 'Sensor wear', ok: enough, goal: '≥70% over 14 d' }
  ];

  /* Clinic list: who to look at first. Limits are the consensus targets (Battelino 2019), for most adults or for older/high-risk adults;
     2 h or more below 54 is the consensus "prolonged" event. The order (lows, highs, missing data, the rest) is a design choice, fixed before
     scripts/triage.js was run. Short records keep a low or high flag; without one they are "cannot judge", never "on target". */
  const GROUPS = { serious: 'Time below {54}', low: 'Time below {70}', high: 'Time above {250}', short: 'Not enough data', tir: 'Time in range', ok: 'Targets met' };
  function triage(M, strict = false) {
    const L = LIMITS(strict), tbr = M.vlow + M.low, long = prolonged(M), short = !enough(M);
    const hit = { serious: M.vlow >= 1 || long > 0, low: tbr >= L.tbr, high: M.vhigh >= L.vhigh, short, tir: M.tir <= L.tir, ok: true };
    const group = Object.keys(GROUPS).find(k => hit[k]), key = { serious: M.vlow, low: tbr, high: M.vhigh, short: -M.wear, tir: -M.tir, ok: -M.tir }[group];
    return { group, key, short, long, tbr, vhigh: M.vhigh, hit };
  }
  const order = Object.keys(GROUPS), rankList = (L, by = 'low') => [...L].sort((a, b) => (by === 'high' ? b.vhigh - a.vhigh : 0) || order.indexOf(a.group) - order.indexOf(b.group) || b.key - a.key);

  // Ambulatory glucose profile: percentiles per 30-min slot of the local day.
  function agp(rs) {
    ({ rs } = even(rs)); const bins = Array.from({ length: 48 }, () => []);
    for (const r of rs) { const d = new Date(r.t); bins[d.getHours() * 2 + (d.getMinutes() >= 30)].push(r.g); }
    return bins.map(b => [0.05, 0.25, 0.5, 0.75, 0.95].map(p => quantile(b, p)));
  }

  // ---------- Forecasters: ridge, neural network (MLP), ensemble; conformal intervals on top of any model ----------
  // Inputs: current level, changes over the last 30 min, time of day (circadian rhythm). x[0] = 1 (bias).
  const BANDS = ['below 100', '100–180', 'above 180'], band = g => (g < 100 ? 0 : g <= 180 ? 1 : 2);
  const MAX_RATE = 5; // mg/dL per min: physiological ceiling on forecast change (CGM rates rarely exceed 3–4)
  const lcg = seed => { let s = seed >>> 0; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; };
  function feat(rs, i, lags) {
    const f = [1, (rs[i].g - 120) / 50];
    for (let k = 1; k <= lags; k++) f.push((rs[i].g - rs[i - k].g) / 10);
    const d = new Date(rs[i].t), a = 2 * Math.PI * (d.getHours() * 60 + d.getMinutes()) / 1440;
    f.push(Math.sin(a), Math.cos(a));
    return f;
  }
  const regular = (rs, a, b, step) => {
    for (let k = a; k < b; k++) if (Math.abs(rs[k + 1].t - rs[k].t - step * MIN) > step * MIN / 2) return false;
    return true;
  };
  function windows(rs, lags, h, step) {
    const W = { X: [], Y: [], base: [], y: [], t: [] };
    for (let i = lags; i + h < rs.length; i++) {
      if (!regular(rs, i - lags, i + h, step)) continue;
      W.X.push(feat(rs, i, lags)); W.Y.push(rs[i + h].g - rs[i].g); W.base.push(rs[i].g); W.y.push(rs[i + h].g); W.t.push(rs[i].t);
    }
    return W;
  }
  function solve(A, b) { // Gaussian elimination, partial pivoting
    const n = b.length, M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    const x = Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) x[r] = (M[r][n] - dot(M[r].slice(r + 1, n), x.slice(r + 1))) / M[r][r];
    return x;
  }
  function ridge(X, Y, lambda) {
    const d = X[0].length, A = Array.from({ length: d }, (_, i) => Array.from({ length: d }, (_, j) => (i === j && i ? lambda : 0)));
    const b = Array(d).fill(0);
    X.forEach((x, n) => { for (let i = 0; i < d; i++) { b[i] += x[i] * Y[n]; for (let j = 0; j < d; j++) A[i][j] += x[i] * x[j]; } });
    return solve(A, b);
  }

  /* One-hidden-layer neural network (tanh), Adam, seeded; early stopping on the last 15% of training windows
     (chronological, so calibration data never influence training). `init` = pretrained theta for fine-tuning. */
  function trainMLP(X, Y, { hidden = 16, epochs = 60, lr = 0.005, seed = 1, init = null, patience = 8, batch = 32 } = {}) {
    const rnd = lcg(seed), S = 20, d = X[0].length - 1, H = init ? init.hidden : hidden;
    const iB1 = H * d, iW2 = iB1 + H, iB2 = iW2 + H, nP = iB2 + 1, th = new Float64Array(nP);
    if (init) th.set(init.theta);
    else {
      const l1 = Math.sqrt(6 / (d + H)), l2 = Math.sqrt(6 / (H + 1));
      for (let p = 0; p < iB1; p++) th[p] = (rnd() * 2 - 1) * l1;
      for (let j = 0; j < H; j++) th[iW2 + j] = (rnd() * 2 - 1) * l2;
    }
    const pred = (t, x) => { let y = t[iB2]; for (let j = 0; j < H; j++) { let z = t[iB1 + j]; for (let k = 0; k < d; k++) z += t[j * d + k] * x[k + 1]; y += t[iW2 + j] * Math.tanh(z); } return y; };
    const n = X.length, nv = Math.max(1, Math.floor(n * 0.15)), nt = n - nv, Ys = Y.map(y => y / S);
    const m = new Float64Array(nP), v = new Float64Array(nP), g = new Float64Array(nP), a = new Float64Array(H), idx = Array.from({ length: nt }, (_, i) => i);
    const vloss = () => { let s = 0; for (let i = nt; i < n; i++) s += (pred(th, X[i]) - Ys[i]) ** 2; return s / nv; };
    let best = vloss(), bestTh = th.slice(), bad = 0, t = 0, ep = 0;
    for (; ep < epochs; ep++) {
      for (let i = nt - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
      for (let s = 0; s < nt; s += batch) {
        g.fill(0); const B = Math.min(batch, nt - s);
        for (let b = 0; b < B; b++) {
          const x = X[idx[s + b]]; let y = th[iB2];
          for (let j = 0; j < H; j++) { let z = th[iB1 + j]; for (let k = 0; k < d; k++) z += th[j * d + k] * x[k + 1]; a[j] = Math.tanh(z); y += th[iW2 + j] * a[j]; }
          const dy = 2 * (y - Ys[idx[s + b]]) / B;
          g[iB2] += dy;
          for (let j = 0; j < H; j++) {
            g[iW2 + j] += dy * a[j];
            const dz = dy * th[iW2 + j] * (1 - a[j] * a[j]);
            g[iB1 + j] += dz;
            for (let k = 0; k < d; k++) g[j * d + k] += dz * x[k + 1];
          }
        }
        t++;
        const c1 = 1 - 0.9 ** t, c2 = 1 - 0.999 ** t;
        for (let p = 0; p < nP; p++) { m[p] = 0.9 * m[p] + 0.1 * g[p]; v[p] = 0.999 * v[p] + 0.001 * g[p] * g[p]; th[p] -= lr * (m[p] / c1) / (Math.sqrt(v[p] / c2) + 1e-8); }
      }
      const L = vloss();
      if (L < best - 1e-7) { best = L; bestTh = th.slice(); bad = 0; } else if (++bad >= patience) break;
    }
    return { kind: 'mlp', hidden: H, theta: bestTh, epochs: ep, predict: x => S * pred(bestTh, x) };
  }

  function train(kind, X, Y, o) {
    if (kind === 'ridge') { const w = ridge(X, Y, o.lambda); return { kind, w, predict: x => dot(w, x) }; }
    const nn = trainMLP(X, Y, o);
    if (kind === 'mlp') return nn;
    const w = ridge(X, Y, o.lambda);
    return { kind: 'ensemble', w, hidden: nn.hidden, theta: nn.theta, predict: x => (dot(w, x) + nn.predict(x)) / 2 };
  }

  const cq = (s, alpha) => s[Math.max(0, Math.min(s.length - 1, Math.ceil((s.length + 1) * (1 - alpha)) - 1))];
  const pos = (s, v) => { let lo = 0, hi = s.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (s[mid] < v) lo = mid + 1; else hi = mid; } return lo; };

  /* Chronological split: 60% train, 20% conformal calibration, 20% held-out test.
     With `test` (a later series, e.g. OhioT1DM testing file): 80% train, 20% calibration, test = that series.
     model: 'ridge' | 'mlp' | 'ensemble'. mondrian: calibrate the interval separately per glucose band.
     Also scored on test: adaptive conformal (Gibbs & Candès 2021; outcomes arrive `horizon` later),
     coverage per glucose band and night/day, and a rolling 24-h coverage monitor for drift.
     Alert rule: lower bound of the interval < 70 mg/dL, scored only where glucose is ≥70 now. */
  /* pool: other patients' series added to training (never to calibration or test).
     fixed: an already-trained model (e.g. population network): no training, own data only calibrate and test.
     boot: bootstrap seed — resample training windows with replacement (prediction-stability analysis). */
  function fit(rs, { horizon = 30, step = inferStep(rs), lags = 6, alpha = 0.1, lambda = 1, test = null, model = 'ridge', mondrian = false,
    init = null, epochs = 60, seed = 1, gamma = 0.005, pool = null, fixed = null, boot = 0, alert = 'interval' } = {}) {
    const h = Math.round(horizon / step);
    let W = windows(rs, lags, h, step), n = W.X.length;
    if (n < 300) throw new Error(`Need at least 300 regularly spaced ${step}-min windows; found ${n}.`);
    let a = Math.floor(n * 0.6), b = Math.floor(n * 0.8);
    if (test) {
      const T = windows(test, lags, h, step);
      if (!T.X.length) throw new Error('Test series has no regularly spaced windows.');
      a = Math.floor(n * 0.8); b = n;
      for (const k of Object.keys(W)) W[k] = W[k].concat(T[k]);
      n = W.X.length;
    }
    let Xtr = W.X.slice(0, a), Ytr = W.Y.slice(0, a);
    const means = Xtr[0].map((_, k) => sum(Xtr.map(x => x[k])) / a), lim = MAX_RATE * horizon;
    if (boot) { const r = lcg(boot * 7919), ix = Array.from({ length: a }, () => Math.floor(r() * a)).sort((p, q) => p - q); Xtr = ix.map(i => Xtr[i]); Ytr = ix.map(i => Ytr[i]); }
    if (pool) { // other patients first, own windows last: early stopping then validates on this patient's latest training data
      const P = pool.map(s => windows(s, lags, h, step));
      Xtr = [].concat(...P.map(p => p.X), Xtr); Ytr = [].concat(...P.map(p => p.Y), Ytr);
    }
    const M = fixed || train(model, Xtr, Ytr, { lambda, init, epochs, seed: seed + boot });
    const P = i => Math.max(-lim, Math.min(lim, M.predict(W.X[i])));
    const calRaw = [], calG = [[], [], []], sgn = [], sgnG = [[], [], []];
    for (let i = a; i < b; i++) { const d = W.Y[i] - P(i), r = Math.abs(d); calRaw.push(r); calG[band(W.base[i])].push(r); sgn.push(d); sgnG[band(W.base[i])].push(d); }
    const asc = (p, q) => p - q, cal = [...calRaw].sort(asc);
    calG.forEach(c => c.sort(asc));
    const q = cq(cal, alpha), qG = calG.map(c => (c.length >= 30 ? cq(c, alpha) : q));
    const qOf = g => (mondrian ? qG[band(g)] : q);
    /* Risk of a low = conformal predictive distribution: share of calibration errors (signed, same glucose band) that would
       carry this forecast below 70. Alerting when risk ≥ pt maximises net benefit at pt if risks are calibrated, so pt is the
       clinician's trade-off (1 caught low is worth 1/pt − 1 false alerts), not a parameter tuned on outcomes. */
    sgn.sort(asc); sgnG.forEach(c => c.sort(asc));
    const risk = (g, d) => { const S = sgnG[band(g)].length >= 30 ? sgnG[band(g)] : sgn; return (pos(S, 70 - g - d) + 0.5) / (S.length + 1); };
    const alertOf = (lb, pr) => (alert === 'interval' ? lb < 70 : pr >= alert);

    let ae = 0, se = 0, pae = 0, cov = 0, tp = 0, fp = 0, fn = 0, tn = 0, clamped = 0, at = alpha, covA = 0, run = 0;
    const grp = BANDS.map(() => ({ n: 0, c: 0 })), night = { n: 0, c: 0 }, day = { n: 0, c: 0 };
    const sorted = cal.slice(), fifo = calRaw.slice(), queue = [], hits = [], monitor = [], WIN = Math.round(1440 / step), scored = [];
    let pse = 0;
    const every = Math.max(1, Math.floor((n - b) / 120));
    for (let i = b; i < n; i++) {
      if (Math.abs(M.predict(W.X[i])) > lim) clamped++;
      const yh = W.base[i] + P(i), y = W.y[i], e = Math.abs(y - yh), qi = qOf(W.base[i]), ok = e <= qi ? 1 : 0;
      ae += e; se += e * e; pae += Math.abs(y - W.base[i]); pse += (y - W.base[i]) ** 2; cov += ok;
      const gb = grp[band(W.base[i])]; gb.n++; gb.c += ok;
      const nd = new Date(W.t[i]).getHours() < 6 ? night : day; nd.n++; nd.c += ok;
      if (W.base[i] >= 70) { const pr = risk(W.base[i], P(i)), al = alertOf(yh - qi, pr), hy = y < 70; al ? (hy ? tp++ : fp++) : (hy ? fn++ : tn++); scored.push([yh - qi, hy, pr]); }
      // adaptive conformal: apply only outcomes already observed at this time
      while (queue.length && queue[0].at <= W.t[i]) {
        const o = queue.shift();
        at += gamma * (alpha - o.miss);
        sorted.splice(pos(sorted, o.e), 0, o.e); fifo.push(o.e);
        if (fifo.length > 4000) sorted.splice(pos(sorted, fifo.shift()), 1);
      }
      const qa = at <= 0 ? Infinity : at >= 1 ? 0 : cq(sorted, at);
      covA += e <= qa;
      queue.push({ at: W.t[i] + horizon * MIN, miss: e > qa ? 1 : 0, e });
      hits.push(ok); run += ok;
      if (hits.length > WIN) run -= hits[hits.length - WIN - 1];
      if (hits.length >= WIN && (i - b) % every === 0) monitor.push({ t: W.t[i], c: run / WIN });
    }
    const m = n - b, rate = o => (o.n ? o.c / o.n : NaN), lowest = monitor.length ? Math.min(...monitor.map(p => p.c)) : NaN;
    const sens = tp / (tp + fn || 1), spec = tn / (tn + fp || 1), ap = avgPrecision(scored), N = tp + fp + fn + tn, prev = (tp + fn) / (N || 1);
    const dc = decisionCurve(scored), rcal = riskCalibration(scored);
    return {
      kind: M.kind, predict: M.predict, w: M.w, theta: M.theta, hidden: M.hidden, means, q, qG, mondrian,
      horizon, step, lags, alpha, alert, risk, nTrain: a, nCal: b - a, nTest: m, scored, // scored: [lower bound, low?, risk] per alert-eligible test window
      test: { mae: ae / m, rmse: Math.sqrt(se / m), persistenceMae: pae / m, persistenceRmse: Math.sqrt(pse / m), coverage: cov / m, coverageAdaptive: covA / m,
        sens, spec, ppv: tp / (tp + fp || 1), tp, fp, fn, tn, clamped, balancedAccuracy: (sens + spec) / 2, ap, prevalence: prev,
        netBenefit: [0.05, 0.1, 0.2].map(pt => ({ pt, model: netBenefit(tp, fp, N, pt), alertAll: netBenefit(tp + fn, fp + tn, N, pt) })),
        alertsPerDay: (tp + fp) / (N * step / 1440 || 1), decisionCurve: dc, riskCalibration: rcal,
        fewEvents: tp + fn < 20, leakageFlag: tp + fn >= 20 && (ap > 0.99 || (sens > 0.99 && spec > 0.99)),
        byBand: BANDS.map((label, k) => ({ label, n: grp[k].n, coverage: rate(grp[k]) })),
        night: { n: night.n, coverage: rate(night) }, day: { n: day.n, coverage: rate(day) },
        monitor, lowestRolling: lowest, drift: lowest < 1 - alpha - 0.1 }
    };
  }

  // Average precision for lows, ranking windows by the interval's lower edge (lower = more alarming). Imbalance-aware.
  function avgPrecision(sc) {
    const P = sc.filter(s => s[1]).length; if (!P) return NaN;
    let hit = 0, ap = 0; [...sc].sort((p, q) => p[0] - q[0]).forEach((s, k) => { if (s[1]) ap += ++hit / (k + 1); });
    return ap / P;
  }
  // Decision-curve net benefit (Vickers 2006) at threshold probability pt.
  const netBenefit = (tp, fp, n, pt) => (n ? tp / n - fp / n * pt / (1 - pt) : NaN);
  const PTS = [0.02, 0.05, 0.1, 0.15, 0.2, 0.3];
  // Net benefit across thresholds for: alert if risk ≥ pt; interval-edge rule; alert everyone. sc = [lower bound, low?, risk].
  function decisionCurve(sc, step = null) {
    const N = sc.length, L = sc.filter(s => s[1]).length, iv = sc.filter(s => s[0] < 70), ivTp = iv.filter(s => s[1]).length;
    return PTS.map(pt => {
      const al = sc.filter(s => s[2] >= pt), tp = al.filter(s => s[1]).length;
      return { pt, risk: netBenefit(tp, al.length - tp, N, pt), interval: netBenefit(ivTp, iv.length - ivTp, N, pt), all: netBenefit(L, N - L, N, pt),
        sens: tp / (L || 1), ppv: tp / (al.length || 1), alertRate: al.length / (N || 1) };
    });
  }
  // Calibration of the risk of a low: Brier score, observed vs mean predicted, logistic recalibration intercept and slope
  // (ideal 0 and 1), AUROC (Mann–Whitney).
  function riskCalibration(sc) {
    const N = sc.length, L = sc.filter(s => s[1]).length;
    if (!N || !L || L === N) return { n: N, lows: L, brier: NaN, observed: L / (N || 1), predicted: NaN, intercept: NaN, slope: NaN, auroc: NaN };
    const lg = p => Math.log(Math.min(1 - 1e-4, Math.max(1e-4, p)) / (1 - Math.min(1 - 1e-4, Math.max(1e-4, p))));
    let b0 = 0, b1 = 1;
    for (let it = 0; it < 30; it++) { // Newton–Raphson, outcome ~ logit(risk)
      let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
      for (const s of sc) { const x = lg(s[2]), m = 1 / (1 + Math.exp(-(b0 + b1 * x))), w = m * (1 - m), r = (s[1] ? 1 : 0) - m; g0 += r; g1 += r * x; h00 += w; h01 += w * x; h11 += w * x * x; }
      const det = h00 * h11 - h01 * h01; if (Math.abs(det) < 1e-12) break;
      const d0 = (h11 * g0 - h01 * g1) / det, d1 = (h00 * g1 - h01 * g0) / det; b0 += d0; b1 += d1;
      if (Math.abs(d0) + Math.abs(d1) < 1e-8) break;
    }
    const pos = sc.filter(s => s[1]).map(s => s[2]), neg = sc.filter(s => !s[1]).map(s => s[2]).sort((p, q) => p - q);
    let u = 0; for (const p of pos) { const lo = neg.filter(v => v < p).length, eq = neg.filter(v => v === p).length; u += lo + eq / 2; }
    return { n: N, lows: L, brier: sc.reduce((t, s) => t + (s[2] - (s[1] ? 1 : 0)) ** 2, 0) / N, observed: L / N,
      predicted: sc.reduce((t, s) => t + s[2], 0) / N, intercept: b0, slope: b1, auroc: u / (pos.length * neg.length) };
  }

  /* Prediction-level stability (GUSTO-1 stability study, arXiv:2609.19019): refit on B bootstrap resamples of the training
     windows; on the same test windows report MAPE (mean |forecast change|, mg/dL) and CII (share of alert decisions that flip). */
  function stability(rs, o = {}, B = 10) {
    const step = o.step || inferStep(rs), horizon = o.horizon || 30, lags = o.lags || 6, W = windows(rs, lags, Math.round(horizon / step), step);
    const b = Math.floor(W.X.length * 0.8), lim = MAX_RATE * horizon;
    const run = boot => { const f = fit(rs, { ...o, step, horizon, boot }); return W.X.slice(b).map((x, j) => { const g = W.base[b + j], d = Math.max(-lim, Math.min(lim, f.predict(x))), yh = g + d; return [yh, f.alert === 'interval' ? yh - (f.mondrian ? f.qG[band(g)] : f.q) < 70 : f.risk(g, d) >= f.alert]; }); };
    const P0 = run(0); let ad = 0, flips = 0, cnt = 0;
    for (let k = 1; k <= B; k++) run(k).forEach((p, j) => { ad += Math.abs(p[0] - P0[j][0]); if (W.base[b + j] >= 70) { flips += p[1] !== P0[j][1]; cnt++; } });
    return { mape: ad / (B * P0.length), cii: flips / (cnt || 1), B };
  }

  // Same data, every model and calibration: the comparison a reviewer asks for first.
  function compare(rs, opts = {}) {
    return [['ridge', false], ['mlp', false], ['ensemble', false], ['ridge', true], ['ensemble', true]].map(([model, mondrian]) => {
      const t0 = Date.now(), f = fit(rs, { ...opts, model, mondrian });
      return { model, mondrian, ms: Date.now() - t0, ...f.test, monitor: undefined, netBenefit: undefined };
    });
  }

  // Forecast from the last window. Contributions by occlusion: change in forecast when an input is set to its
  // training mean (exact for ridge; model-agnostic for the network and ensemble).
  function forecast(model, rs) {
    const { lags, step, q } = model, i = rs.length - 1;
    if (i < lags || !regular(rs, i - lags, i, step)) return null;
    const x = feat(rs, i, lags), lim = MAX_RATE * model.horizon, f = v => Math.max(-lim, Math.min(lim, model.predict(v)));
    const fx = f(x), yh = rs[i].g + fx, qi = model.mondrian ? model.qG[band(rs[i].g)] : q;
    const occl = ks => { const z = x.slice(); ks.forEach(k => { z[k] = model.means[k]; }); return fx - f(z); };
    return {
      t: rs[i].t + model.horizon * MIN, now: rs[i].g, low: rs[i].g < 70, yhat: yh, lo: yh - qi, hi: yh + qi, risk: model.risk(rs[i].g, fx),
      alert: model.alert === 'interval' ? yh - qi < 70 : model.risk(rs[i].g, fx) >= model.alert,
      band: BANDS[band(rs[i].g)], clamped: Math.abs(model.predict(x)) > lim,
      contrib: [{ f: 'Current level', v: occl([1]) }, ...Array.from({ length: lags }, (_, k) => ({ f: `Change over ${(k + 1) * step} min`, v: occl([k + 2]) })),
        { f: 'Time of day', v: occl([lags + 2, lags + 3]) }]
    };
  }

  // Synthetic CGM (seeded) for demo and tests. Not patient data.
  function simulate(days = 14, seed = 7) {
    let s = seed >>> 0;
    const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
    const bump = (dt, tau) => (dt / tau) * Math.exp(1 - dt / tau);
    const ev = [];
    for (let d = 0; d < days; d++) {
      for (const [hr, c] of [[7.5, 105], [12.5, 120], [19, 140]]) ev.push({ at: d * 1440 + (hr + gauss() * 0.5) * 60, a: c * (0.6 + 0.8 * rnd()), meal: 1 });
      if (rnd() < 0.4) ev.push({ at: d * 1440 + (1.5 + 3.5 * rnd()) * 60, a: 70 + 40 * rnd() });
      if (rnd() < 0.25) ev.push({ at: d * 1440 + (15 + 3 * rnd()) * 60, a: 40 + 30 * rnd() });
    }
    const t0 = new Date(2026, 10, 1).getTime(), out = [];
    let ar = 0;
    for (let i = 0; i < days * 288; i++) {
      ar = 0.9 * ar + 1.4 * gauss();
      if (i % 2016 > 1100 && i % 2016 < 1124) continue; // 2-h sensor gap each week
      const m = i * 5;
      let g = 142 + 14 * Math.sin(2 * Math.PI * (m % 1440) / 1440 - 1.3) + ar;
      for (const e of ev) {
        const dt = (m - e.at) / 60;
        if (dt < 0 || dt > 7) continue;
        g += e.meal ? e.a * bump(dt, 0.9) - 0.45 * e.a * bump(dt, 2.6) : -e.a * bump(dt, 0.8);
      }
      out.push({ t: t0 + m * MIN, g: Math.round(Math.max(40, Math.min(400, g))) });
    }
    out.unit = 'mg/dL';
    return out;
  }

  // ---------- LLM layer: numbers come from code, language from the model, every number is checked ----------
  const r1 = x => Math.round(x * 10) / 10;
  // De-identified, aggregate facts only. No raw readings, timestamps or identifiers leave the device.
  function llmSummary(M, rs, model, strict = false) {
    const P = agp(rs), L = LIMITS(strict), block = k => P.slice(k * 8, k * 8 + 8);
    const med = (b, j) => r1(quantile(b.map(p => p[j]).filter(isFinite), 0.5));
    return {
      period_days: r1(M.days), sensor_wear_pct: r1(M.wear), mean_mgdl: r1(M.mean), gmi_pct: r1(M.gmi), cv_pct: r1(M.cv),
      tir_70_180_pct: r1(M.tir), tbr_below70_pct: r1(M.vlow + M.low), tbr_below54_pct: r1(M.vlow),
      tar_above180_pct: r1(M.high + M.vhigh), tar_above250_pct: r1(M.vhigh), gri: r1(M.gri), gri_zone: M.griZone,
      hypo_events_below70: M.l1.length, hypo_events_below54: M.l2.length,
      nocturnal_hypo_events_00_06: M.l1.filter(e => new Date(e.start).getHours() < 6).length,
      targets_for: strict ? 'older or high-risk adults' : 'most adults', target_limits_pct: { tir_above: L.tir, tbr70_below: L.tbr, tbr54_below: L.vlow, tar250_below: L.vhigh },
      targets_met: Object.fromEntries(targets(strict).map(t => [say(t.label), t.ok(M)])),
      profile_4h_blocks: ['00-04', '04-08', '08-12', '12-16', '16-20', '20-24'].map((w, k) => ({ window: w, median: med(block(k), 2), p5: med(block(k), 0), p95: med(block(k), 4) })),
      forecast_validation: model ? { horizon_min: model.horizon, mae_mgdl: r1(model.test.mae), no_change_mae_mgdl: r1(model.test.persistenceMae),
        interval_coverage_pct: r1(100 * model.test.coverage), low_sensitivity_pct: r1(100 * model.test.sens) } : null
    };
  }

  const NARRATIVE_PROMPT = `You interpret continuous glucose monitoring (CGM) summaries for clinicians.
Rules:
- Use only numbers that appear in the JSON. Never estimate, round to tens, or invent values.
- Do not recommend medication, insulin doses, carbohydrate amounts or any treatment change.
- Follow the consensus reading order: 1) data sufficiency, 2) hypoglycaemia (time below range, events, nocturnal timing),
  3) time in range and hyperglycaemia, 4) variability, 5) patterns by time of day, 6) two questions to discuss at the visit.
- Plain text, numbered points, under 200 words.
- End with: "AI-generated from computed metrics; verify before clinical use."`;

  // Consensus constants an interpretation may legitimately mention.
  const CONSTS = [1, 2, 4, 5, 14, 15, 25, 36, 50, 54, 70, 180, 250];
  function checkGrounding(text, summary) {
    const allowed = [...CONSTS];
    (function walk(o) { for (const v of Object.values(o || {})) typeof v === 'number' ? allowed.push(v) : v && typeof v === 'object' && walk(v); })(summary);
    const skip = [...text.matchAll(/\b\d{1,2}(:\d{2})?\s*(am|pm|a\.m\.|p\.m\.)|\b\d{1,2}:\d{2}\b|\b\d{2}-\d{2}\b|^\s*\d+\.(?=\s)/gim)].map(m => [m.index, m.index + m[0].length]);
    const nums = [];
    for (const m of text.matchAll(/\d+(?:\.\d+)?/g)) {
      if (skip.some(([a, b]) => m.index >= a && m.index < b) || /[A-Za-z]/.test(text[m.index - 1] || '')) continue;
      const n = +m[0];
      nums.push({ n, i: m.index, len: m[0].length, ok: allowed.some(v => Math.abs(n - v) < 0.051 || n === Math.round(v)) });
    }
    return { nums, unsupported: nums.filter(x => !x.ok).map(x => x.n) };
  }
  /* A word check, not understanding. Advice: a treatment word and an instruction in the same sentence. `treatmentWords` lists every treatment word, because the
     summary holds no treatment data: only a text with none of them may be labelled clean. */
  const TREAT = /\b(insulin\w*|basal|bolus\w*|dos(?:e|es|ed|ing|age)|units?|iu|pump\w*|closed[- ]loop|carb\w*|glucose (?:tablets?|gel)|dextrose|juice|snacks?|glucagon|metformin|\w+(?:gliptin|gliflozin|glitazone|glinide|glutide)s?|gliclazide|glimepiride|glipizide|glyburide|glibenclamide|sulfonylureas?|sulphonylureas?|glp-?1\w*|sglt-?2\w*|dpp-?4\w*|tirzepatide|glargine|degludec|detemir|lispro|aspart|glulisine|nph|medic(?:ation|ine)s?|drugs?|therap(?:y|ies)|treatments?|correction factor)\b/gi;
  const ACT = /\b(increas|decreas|reduc|rais|lower|adjust|titrat|start|stop|switch|chang|mov|skip|halv|doubl|add|giv(?:e|ing)\b|tak(?:e|ing)\b|eat|drink|consider|recommend|suggest|should|must|try|us(?:e|ing)\b|set\b|avoid|hold|omit|cut|split|shift|prescrib|initiat|discontinu|intensif|optimi[sz]|review|need)\w*/i;
  const treatmentWords = text => [...new Set((text.match(TREAT) || []).map(w => w.toLowerCase()))];
  const safetyFlags = text => text.split(/(?<=[.!?;])\s+|\n+/).filter(x => treatmentWords(x).length && ACT.test(x)).map(x => x.trim());

  /* No-LLM interpretation: deterministic rules in the consensus reading order (ATTD 2019). Every number is copied
     from the summary, so it always passes checkGrounding. Also the non-LLM comparator arm in Study B. */
  function narrative(s) {
    const met = (v, ok, goal) => `${v}% (target ${goal}, ${ok ? 'met' : 'not met'})`;
    const T = s.target_limits_pct, tbr70 = s.tbr_below70_pct < T.tbr70_below, tbr54 = s.tbr_below54_pct < T.tbr54_below;
    const blocks = s.profile_4h_blocks.filter(b => isFinite(b.median));
    const peak = blocks.reduce((p, c) => (c.median > p.median ? c : p), blocks[0]);
    const trough = blocks.reduce((p, c) => (c.p5 < p.p5 ? c : p), blocks[0]);
    const full = enough({ days: s.period_days, wear: s.sensor_wear_pct });
    const out = [
      `1. Data: ${s.period_days} days with ${s.sensor_wear_pct}% sensor wear, ${full ? 'sufficient for interpretation' : 'below the 14-day, 70% standard, so interpret with caution'}.`,
      `2. Hypoglycaemia${tbr70 && tbr54 ? '' : ' (priority)'}: time below 70 is ${met(s.tbr_below70_pct, tbr70, `<${T.tbr70_below}%`)} and below 54 is ${met(s.tbr_below54_pct, tbr54, `<${T.tbr54_below}%`)}; ${s.hypo_events_below70} events below 70, ${s.hypo_events_below54} below 54, ${s.nocturnal_hypo_events_00_06} starting between 00-06.`,
      `3. Time in range 70-180 is ${met(s.tir_70_180_pct, s.tir_70_180_pct > T.tir_above, `>${T.tir_above}%`)}; above 180 is ${s.tar_above180_pct}% and above 250 is ${s.tar_above250_pct}%. Mean glucose ${s.mean_mgdl} mg/dL, GMI ${s.gmi_pct}%.`,
      `4. Variability: CV ${s.cv_pct}%, ${s.cv_pct <= 36 ? 'stable (target ≤36%)' : 'unstable (target ≤36%), which raises hypoglycaemia risk'}. GRI ${s.gri}, zone ${s.gri_zone}.`,
      `5. Daily pattern: median glucose is highest in ${peak.window} (${peak.median} mg/dL); the lowest 5th percentile, ${trough.p5} mg/dL, falls in ${trough.window}.`,
      `6. Questions for the visit: ${s.nocturnal_hypo_events_00_06 > 0 ? 'What precedes the night-time lows?' : tbr70 ? 'Are hypoglycaemia symptoms still recognised?' : 'When do the lows happen, and are they felt?'} ${s.tar_above180_pct >= 25 ? `What drives the rise in ${peak.window}?` : 'Which daily routines keep glucose in range, and are they sustainable?'}`,
      'Rule-based summary from computed metrics; verify before clinical use.'
    ];
    return out.join('\n');
  }

  // ---------- Clinic brief: which daily patterns are established, which need review, which cannot be judged ----------
  const DAYPARTS = [['night', '00–06'], ['morning', '06–12'], ['afternoon', '12–18'], ['evening', '18–24']];
  // P(true day-rate ≥ r | k of n days), Jeffreys prior. With x = sin²θ the Beta(k+½, n−k+½) density is smooth.
  function probRate(k, n, r) {
    const f = t => Math.sin(t) ** (2 * k) * Math.cos(t) ** (2 * (n - k)), t0 = Math.asin(Math.sqrt(r)), N = 2000; let a = 0, b = 0;
    for (let i = 0; i < N; i++) { const t = (i + 0.5) * Math.PI / 2 / N, v = f(t); b += v; if (t >= t0) a += v; }
    return a / b;
  }
  /* Rules fixed before looking at outcomes. A day counts for a 6-h part only if ≥70% of its readings are present.
     low: a hypoglycaemia event (≥15 min <70) overlaps the part; high: ≥2 h above 180 in the part.
     Confirmed: ≥3 days and ≥90% probability that it happens on at least 1 day in 5. Review: seen, but not established.
     Insufficient: fewer than 5 assessable days, so no judgement (never reported as "no pattern"). */
  function patterns(rs, step) {
    if (!step) ({ rs, step } = even(rs));
    const cells = new Map(), key = t => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}|${Math.floor(d.getHours() / 6)}`; };
    for (const r of rs) { const k = key(r.t); const c = cells.get(k) || cells.set(k, { n: 0, hi: 0, low: false, part: +k.split('|')[1], t: r.t }).get(k); c.n++; if (Math.round(r.g) > 180) c.hi += step; }
    for (const e of events(rs, 70, step)) for (let t = e.start; t <= e.end; t += step * MIN) { const c = cells.get(key(t)); if (c) c.low = true; }
    const need = 0.7 * 360 / step, out = [];
    for (const kind of ['low', 'high']) DAYPARTS.forEach(([part, hours], i) => {
      const C = [...cells.values()].filter(c => c.part === i && c.n >= need), hit = C.filter(c => (kind === 'low' ? c.low : c.hi >= 120)), n = C.length, k = hit.length, pr = n ? probRate(k, n, 0.2) : NaN;
      out.push({ kind, part, hours, days: n, hits: k, rate: n ? k / n : NaN, prob: pr, dates: hit.map(c => c.t), tier: n < 5 ? 'Insufficient' : k >= 3 && pr >= 0.9 ? 'Confirmed' : k ? 'Review' : 'NotSeen' });
    });
    return out;
  }
  // One-page brief for a visit. Data below the consensus standard (14 days, 70% wear) caps every pattern at Review. Questions, never treatment.
  const ASK = { low: { night: 'What happens before night-time lows, and does the person wake?', morning: 'What precedes the morning lows: breakfast timing, activity, a missed meal?', afternoon: 'What precedes the afternoon lows: activity, a late or missed meal?', evening: 'What precedes the evening lows: activity earlier in the day, a delayed meal?' },
    high: { night: 'What does the late evening look like before glucose stays high overnight?', morning: 'What does breakfast time look like on the high mornings?', afternoon: 'What does lunch time look like on the high afternoons?', evening: 'What do dinner and evening snacks look like on the high days?' } };
  function brief(rs, M = metrics(rs), strict = false) {
    const full = enough(M), L = LIMITS(strict), rank = { Confirmed: 0, Review: 1, Insufficient: 2, NotSeen: 3 };
    const P = patterns(rs).map(p => ({ ...p, raw: p.tier, tier: p.tier === 'Confirmed' && !full ? 'Review' : p.tier, question: ASK[p.kind][p.part] }));
    const tbr = M.vlow + M.low, flags = [];
    if (M.vlow >= 1) flags.push(`Time below {54} is ${r1(M.vlow)}% (target <1%), ${M.l2.length} events`);
    if (tbr >= L.tbr) flags.push(`Time below {70} is ${r1(tbr)}% (target <${L.tbr}%)`);
    const long = prolonged(M); if (long) flags.push(`${long} prolonged event${long > 1 ? 's' : ''} below {54} lasting 2 h or more`);
    return { enough: full, days: M.days, wear: M.wear, safety: flags, patterns: P.sort((a, b) => rank[a.tier] - rank[b.tier] || (a.kind === 'low' ? 0 : 1) - (b.kind === 'low' ? 0 : 1) || b.rate - a.rate) };
  }

  /* Did the last two weeks differ from the two before, beyond this person's own day-to-day swings? Welch interval on daily values (a day needs 70% of
     its readings; 10 such days on each side). 99%, because a clinic list repeats the test for every patient. scripts/change.js measures how often it is wrong. */
  function change(rs, days = 14) {
    let step; ({ rs, step } = even(recent(rs, 2 * days))); const e = rs.length ? rs[rs.length - 1].t : 0, D = Array.from({ length: 2 * days }, () => []); for (const r of rs) { const k = Math.floor((e - r.t) / (1440 * MIN)); if (k < 2 * days) D[k].push(Math.round(r.g)); }
    const full = D.map(g => g.length >= 0.7 * 1440 / step), A = D.filter((_, k) => k < days && full[k]), B = D.filter((_, k) => k >= days && full[k]);
    return A.length < 10 || B.length < 10 ? null : { tir: welch(A, B, x => x >= 70 && x <= 180), tbr: welch(A, B, x => x < 70), days: [A.length, B.length] };
  }
  function welch(A, B, f) { // difference in mean daily share of readings, percentage points
    const v = [A, B].map(S => S.map(g => 100 * g.filter(f).length / g.length)), m = v.map(x => sum(x) / x.length), s = v.map((x, i) => sum(x.map(y => (y - m[i]) ** 2)) / (x.length - 1) / x.length), se2 = s[0] + s[1];
    const df = se2 ? se2 ** 2 / (s[0] ** 2 / (v[0].length - 1) + s[1] ** 2 / (v[1].length - 1)) : 1, z = 2.5758, t = z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df * df), w = t * Math.sqrt(se2), d = m[0] - m[1];
    return { diff: d, lo: d - w, hi: d + w, clear: w > 0 && Math.abs(d) > w };
  }

  const api = { parseCSV, decode, problem, thin, recent, even, change, targets, say, enough, parseOhioXML, llmSummary, checkGrounding, safetyFlags, treatmentWords, narrative, NARRATIVE_PROMPT, patterns, brief, probRate, metrics, events, agp, fit, compare, forecast, windows, trainMLP, stability, inferStep, avgPrecision, netBenefit, decisionCurve, riskCalibration, BANDS, simulate, quantile, TARGETS, MMOL, GROUPS, triage, rankList };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.GS = api;
})(typeof self !== 'undefined' ? self : this);
