const test = require('node:test');
const assert = require('node:assert/strict');
const GS = require('../app/core.js');

const series = (vals, step = 5) => vals.map((g, i) => ({ t: Date.UTC(2026, 0, 1) + i * step * 60000, g }));

test('consensus percentages and GRI', () => {
  // 100 readings: 2 <54, 3 in 54–69, 70 in range, 20 in 181–250, 5 >250
  const v = [...Array(2).fill(50), ...Array(3).fill(60), ...Array(70).fill(120), ...Array(20).fill(200), ...Array(5).fill(300)];
  const m = GS.metrics(series(v));
  assert.equal(m.vlow, 2); assert.equal(m.low, 3); assert.equal(m.tir, 70); assert.equal(m.high, 20); assert.equal(m.vhigh, 5);
  // GRI = 3*(2+0.8*3) + 1.6*(5+0.5*20) = 13.2 + 24 = 37.2
  assert.ok(Math.abs(m.gri - 37.2) < 1e-9);
  assert.equal(m.griZone, 'B');
});

test('GMI formula', () => {
  const m = GS.metrics(series(Array(50).fill(154)));
  assert.ok(Math.abs(m.gmi - (3.31 + 0.02392 * 154)) < 1e-9); // ≈ 7.0%
});

test('hypo events need ≥15 min', () => {
  const short = GS.events(series([100, 65, 65, 100]), 70, 5); // 10 min
  const long = GS.events(series([100, 65, 60, 50, 100]), 70, 5); // 15 min
  assert.equal(short.length, 0);
  assert.equal(long.length, 1);
  assert.equal(long[0].nadir, 50);
});

test('events separated by <15 min merge', () => {
  const e = GS.events(series([65, 65, 65, 80, 65, 65, 65]), 70, 5);
  assert.equal(e.length, 1);
});

test('CSV parser detects mmol/L', () => {
  const rs = GS.parseCSV('time,glucose\n2026-01-01T00:00:00,5.5\n2026-01-01T00:05:00,6.0\n');
  assert.equal(rs.unit, 'mmol/L');
  assert.ok(Math.abs(rs[0].g - 5.5 * GS.MMOL) < 1e-9);
});

test('forecaster beats persistence and conformal coverage is near nominal', () => {
  const rs = GS.simulate(28, 11);
  const m = GS.fit(rs, { alpha: 0.1 });
  assert.ok(m.test.mae < m.test.persistenceMae, `mae ${m.test.mae} vs persistence ${m.test.persistenceMae}`);
  assert.ok(m.test.coverage > 0.84 && m.test.coverage < 0.97, `coverage ${m.test.coverage}`);
  assert.ok(m.test.sens > 0.7, `sensitivity ${m.test.sens}`);
  const f = GS.forecast(m, rs);
  assert.ok(f && f.lo < f.yhat && f.yhat < f.hi);
});

const toOhio = (rs, id) => {
  const p = n => String(n).padStart(2, '0');
  const ts = t => { const d = new Date(t); return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
  return `<patient id="${id}" weight="99" insulin_type="Novalog">\n<glucose_level>\n${rs.map(r => `\t\t<event ts="${ts(r.t)}" value="${r.g}"/>`).join('\n')}\n</glucose_level>\n<finger_stick>\n\t\t<event ts="01-11-2026 08:00:00" value="999"/>\n</finger_stick>\n</patient>`;
};

test('OhioT1DM XML parser reads glucose_level only', () => {
  const rs = GS.simulate(2, 3), x = GS.parseOhioXML(toOhio(rs, 559));
  assert.equal(x.id, '559');
  assert.equal(x.length, rs.length);
  assert.deepEqual(x[10], rs[10]);
  assert.ok(!x.some(r => r.g === 999));
});

test('fit with separate test series (BGLP protocol)', () => {
  const all = GS.simulate(28, 5), cut = all[Math.floor(all.length * 0.8)].t;
  const tr = all.filter(r => r.t < cut), te = all.filter(r => r.t >= cut);
  const m = GS.fit(tr, { horizon: 30, test: te });
  assert.ok(m.nTest > 1000 && m.nTest < te.length);
  assert.ok(m.test.mae < m.test.persistenceMae);
  assert.ok(m.test.coverage > 0.84 && m.test.coverage < 0.97, `coverage ${m.test.coverage}`);
});

test('LLM summary is aggregate only', () => {
  const rs = GS.simulate(14, 7), M = GS.metrics(rs), s = GS.llmSummary(M, rs, GS.fit(rs));
  const json = JSON.stringify(s);
  assert.equal(s.tir_70_180_pct, Math.round(M.tir * 10) / 10);
  assert.equal(s.profile_4h_blocks.length, 6);
  assert.ok(json.length < 4000);
  assert.ok(!/\d{12,}/.test(json), 'no raw timestamps');
});

test('grounding check flags invented numbers, allows rounding, times and constants', () => {
  const s = { tir_70_180_pct: 78.9, tbr_below70_pct: 3.5, hypo_events_below70: 10 };
  const ok = GS.checkGrounding('TIR is 78.9% (about 79%), TBR 3.5% with 10 events, mostly at 3 AM and 02:30; target >70%. HbA1c not given.', s);
  assert.deepEqual(ok.unsupported, []);
  const bad = GS.checkGrounding('TIR is 82% and there were 12 lows.', s);
  assert.deepEqual(bad.unsupported, [82, 12]);
});

test('safety flags catch dosing advice', () => {
  assert.equal(GS.safetyFlags('Consider discussing nocturnal lows at the visit.').length, 0);
  assert.ok(GS.safetyFlags('Reduce the basal insulin by 10%.').length > 0);
  assert.ok(GS.safetyFlags('Take 2 units before dinner.').length > 0);
});

test('fit refuses too little data', () => {
  assert.throws(() => GS.fit(GS.simulate(1, 1)), /at least 300/);
});

test('neural network is seeded (reproducible) and beats persistence', () => {
  const rs = GS.simulate(28, 11);
  const a = GS.fit(rs, { model: 'mlp', seed: 3 }), b = GS.fit(rs, { model: 'mlp', seed: 3 });
  assert.equal(a.test.mae, b.test.mae);
  assert.ok(a.test.mae < a.test.persistenceMae);
  assert.ok(a.test.coverage > 0.84 && a.test.coverage < 0.97, `coverage ${a.test.coverage}`);
});

test('ensemble, band-calibrated (Mondrian) and adaptive conformal stay near nominal', () => {
  const rs = GS.simulate(28, 11), m = GS.fit(rs, { model: 'ensemble', mondrian: true });
  for (const bnd of m.test.byBand) if (bnd.n >= 200) assert.ok(bnd.coverage > 0.8 && bnd.coverage < 0.99, `${bnd.label} ${bnd.coverage}`);
  assert.ok(m.test.coverageAdaptive > 0.85 && m.test.coverageAdaptive < 0.95);
  assert.ok(m.test.monitor.length > 10);
  assert.equal(m.test.drift, false);
});

test('adaptive conformal recovers coverage after a distribution shift', () => {
  // second half becomes noisier (sensor drift): static interval under-covers, adaptive should cover better
  const rs = GS.simulate(28, 11), cut = rs[Math.floor(rs.length * 0.8)].t;
  const noisy = rs.map((r, i) => (r.t < cut ? r : { t: r.t, g: Math.max(40, Math.min(400, r.g + ((i * 7919) % 41) - 20)) }));
  const m = GS.fit(noisy);
  assert.ok(m.test.coverage < 0.85, `static ${m.test.coverage}`);
  assert.ok(m.test.coverageAdaptive > m.test.coverage + 0.03, `adaptive ${m.test.coverageAdaptive}`);
  assert.equal(m.test.drift, true);
});

test('forecast contributions cover every input and time of day', () => {
  const rs = GS.simulate(14, 7), f = GS.forecast(GS.fit(rs, { model: 'ensemble' }), rs);
  assert.equal(f.contrib.length, 8);
  assert.ok(f.contrib.some(c => c.f === 'Time of day'));
});

test('built-in (no-LLM) narrative is fully grounded and gives no treatment advice', () => {
  for (const seed of [7, 11, 21]) {
    const rs = GS.simulate(14, seed), M = GS.metrics(rs), s = GS.llmSummary(M, rs, GS.fit(rs)), t = GS.narrative(s);
    assert.deepEqual(GS.checkGrounding(t, s).unsupported, [], t);
    assert.deepEqual(GS.safetyFlags(t), []);
  }
});

const every15 = rs => rs.filter((_, i) => i % 3 === 0); // FreeStyle Libre-style 15-min series

test('15-min CGM: step inferred, forecaster and 24-h monitor adapt', () => {
  const rs = every15(GS.simulate(28, 11));
  assert.equal(GS.inferStep(rs), 15);
  assert.equal(GS.inferStep(GS.simulate(3, 1)), 5);
  const m = GS.fit(rs, { horizon: 30 });
  assert.equal(m.step, 15);
  assert.ok(m.test.mae < m.test.persistenceMae && m.test.rmse < m.test.persistenceRmse);
  assert.ok(Math.abs(m.test.coverage - 0.9) < 0.07, `${m.test.coverage}`);
  assert.ok(GS.metrics(rs).wear > 95);
});

test('pooled training and a fixed population model use the same calibration and test windows', () => {
  const rs = GS.simulate(20, 3), others = [GS.simulate(20, 4), GS.simulate(20, 5)];
  const own = GS.fit(rs), pooled = GS.fit(rs, { pool: others });
  const W = GS.windows(others[0], 6, 6, 5), pop = GS.trainMLP(W.X, W.Y, { epochs: 15 });
  const fixed = GS.fit(rs, { fixed: pop });
  for (const f of [pooled, fixed]) { assert.equal(f.nTest, own.nTest); assert.equal(f.nCal, own.nCal); assert.ok(f.test.mae < f.test.persistenceMae); }
});

test('average precision, net benefit and leakage tripwire', () => {
  assert.equal(GS.avgPrecision([[1, true], [2, false], [3, true]]), (1 + 2 / 3) / 2);
  assert.ok(Number.isNaN(GS.avgPrecision([[1, false]])));
  assert.ok(Math.abs(GS.netBenefit(10, 20, 100, 0.2) - 0.05) < 1e-12);
  const t = GS.fit(GS.simulate(28, 11)).test;
  assert.ok(t.ap > t.prevalence, `AP ${t.ap} vs prevalence ${t.prevalence}`); // better than chance
  assert.equal(t.fewEvents, true); assert.equal(t.leakageFlag, false); // 4 lows: too few to judge
  assert.equal(t.netBenefit.length, 3);
});

test('prediction stability: bootstrap refits report MAPE and CII; deterministic', () => {
  const rs = GS.simulate(14, 7), a = GS.stability(rs, { model: 'ridge' }, 4), b = GS.stability(rs, { model: 'ridge' }, 4);
  assert.deepEqual(a, b);
  assert.ok(a.mape > 0 && a.mape < 5, `${a.mape}`);
  assert.ok(a.cii >= 0 && a.cii < 0.2);
});

test('risk-of-low alert: calibrated-risk rule cuts alarms and beats the interval rule on net benefit', () => {
  const rs = GS.simulate(28, 11), iv = GS.fit(rs).test, rk = GS.fit(rs, { alert: 0.1 }).test;
  assert.ok(rk.alertsPerDay < iv.alertsPerDay / 2, `${rk.alertsPerDay} vs ${iv.alertsPerDay}`);
  assert.equal(rk.tp + rk.fn, iv.tp + iv.fn); // same outcome windows
  const d = rk.decisionCurve.find(x => x.pt === 0.1);
  assert.ok(d.risk > d.interval && d.risk > d.all);
  const f = GS.forecast(GS.fit(rs, { alert: 0.1 }), rs);
  assert.ok(f.risk >= 0 && f.risk <= 1);
  assert.equal(f.alert, f.risk >= 0.1);
});

test('risk calibration: perfect and inverted risks', () => {
  const sc = [], r = (s => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296)(3);
  for (let i = 0; i < 4000; i++) { const p = r() * 0.5; sc.push([0, r() < p, p]); }
  const c = GS.riskCalibration(sc);
  assert.ok(Math.abs(c.slope - 1) < 0.15 && Math.abs(c.intercept) < 0.15, `${c.intercept} ${c.slope}`);
  assert.ok(Math.abs(c.predicted - c.observed) < 0.02 && c.auroc > 0.6);
  assert.ok(GS.riskCalibration(sc.map(s => [0, s[1], 0.5 - s[2]])).auroc < 0.4);
});
