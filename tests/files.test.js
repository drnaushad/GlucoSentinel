/* Reading files, the latest reading, counting and the text checks. Every reading below is invented; the layouts are those of the real exports. */
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const GS = require('../app/core.js'), WN = require('../app/warn.js');
const at = (y, m, d, h, i) => new Date(y, m - 1, d, h, i).getTime(), T0 = at(2026, 11, 2, 0, 0), MIN = 6e4, p2 = n => String(n).padStart(2, '0');
const iso = t => { const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
const dmy = t => iso(t).replace(/(\d+)-(\d+)-(\d+)T(\d+:\d+).*/, '$3-$2-$1 $4'), csv = R => 'time,glucose\n' + R.map(r => `${iso(r.t)},${r.g}`).join('\n'), g = rs => rs.map(r => +r.g.toFixed(0));

test('Clarity in German and Spanish: the glucose column, not the insulin or rate columns; sensor rows only', () => {
  const de = GS.parseCSV('"Index";"Zeitstempel (JJJJ-MM-TTThh:mm:ss)";"Ereignisart";"Ereignis-Unterart";"Glukosewert (mmol/L)";"Insulinwert (E)";"Glukose-Änderungsgeschwindigkeit (mmol/L/min)";"Transmitterzeit (Lange Ganzzahl)"\n'
    + '"1";"";"Warnung";"Niedrig";"3,9";"";"";""\n"2";"2026-11-02T00:00:00";"EGV";"";"5,6";"";"0,1";"1001"\n"3";"2026-11-02T00:05:00";"EGV";"";"Niedrig";"";"";"1002"\n"4";"2026-11-02T00:06:00";"Kalibrierung";"";"16,0";"";"";"1003"\n"5";"2026-11-02T00:10:00";"EGV";"";"Hoch";"";"";"1004"\n"6";"2026-11-02T00:15:00";"EGV";"";"10,0";"2,5";"";"1005"\n');
  assert.equal(de.unit, 'mmol/L'); assert.deepEqual(g(de), [101, 39, 401, 180]); assert.equal(de[1].t - de[0].t, 5 * MIN);
  const es = GS.parseCSV('Índice,Marca de tiempo (AAAA-MM-DDThh:mm:ss),Tipo de evento,Valor de glucosa (mg/dL),Valor de insulina (u),Tasa de cambio de glucosa (mg/dL/min)\n1,2026-11-02T00:00:00,EGV,140,,1\n2,2026-11-02T00:05:00,EGV,Bajo,,\n3,2026-11-02T00:10:00,EGV,Alto,,\n');
  assert.deepEqual(g(es), [140, 39, 401]);
});
test('LibreView in German and Spanish: stored values only, decimal commas, day first', () => {
  const de = GS.parseCSV('Glukosewerte,Erstellt am,15-11-2026 09:00 UTC,Erstellt von,X\nGerät,Seriennummer,Gerätezeitstempel,Aufzeichnungstyp,Glukosewert-Verlauf mmol/L,Glukose-Scan mmol/L,Notizen\nL,1,02-11-2026 00:00,0,"5,5",,\nL,1,02-11-2026 00:07,1,,"9,9",\nL,1,02-11-2026 00:15,0,"6,0",,\nL,1,13-11-2026 00:15,0,"6,1",,\n');
  assert.equal(de.unit, 'mmol/L'); assert.deepEqual(g(de), [99, 108, 110]); assert.equal(de[0].t, T0); assert.equal(de.latest, undefined);
  const es = GS.parseCSV('Datos de glucosa,Generado el,03-11-2026 09:00 UTC,Generado por,X\nDispositivo,Número de serie,Sello de tiempo del dispositivo,Tipo de registro,Historial de glucosa mg/dL,Escaneo de glucosa mg/dL\nL,1,02-11-2026 00:00,0,100,\nL,1,02-11-2026 00:15,0,98,\n');
  assert.deepEqual(g(es), [100, 98]); assert.equal(es[1].t - es[0].t, 15 * MIN);
});
test('Low and high written as impossible numbers follow the readings around them; stray sensor codes are left out and counted', () => {
  const head = 'Name:X\nTimestamp,CGM Glucose Value (mmol/l),Serial Number\n', row = (v, i) => `${iso(T0 + i * 5 * MIN).replace('T', ' ').slice(0, 16)},${v},1`;
  const rs = GS.parseCSV(head + [3.4, 2.6, 0.1, 0.1, 2.8, 6, 12, 18, 21, 111.1, 111.1, 20, 9, 0.1, 9].map(row).join('\n'));
  assert.equal(rs.unit, 'mmol/L'); assert.deepEqual(g(rs), [61, 47, 39, 39, 50, 108, 216, 324, 378, 401, 401, 360, 162, 162]); assert.equal(rs.skipped, 1);
  const odd = GS.parseCSV(csv([120, 5, 118, 'ERR', 116].map((x, i) => ({ t: T0 + i * 5 * MIN, g: x })))); assert.deepEqual(g(odd), [120, 118, 116]); assert.equal(odd.skipped, 2);
});
test('other shapes: UTF-16, Korean clock words, no header, an index column, two-digit years, Unix time', () => {
  const same = (text, want, dt = 5) => { const rs = GS.parseCSV(text); assert.deepEqual(g(rs), want, text); assert.equal(rs[1].t - rs[0].t, dt * MIN, text); return rs; };
  const u = 'time\tglucose\r\n2026-11-02 00:00\t100\r\n2026-11-02 00:05\t105\r\n'; same(GS.decode(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(u, 'utf16le')])), [100, 105]); same(GS.decode(Buffer.from('\ufeff' + u)), [100, 105]);
  assert.equal(same('측정 시간,혈당 (mg/dL)\n2026-11-02 오후 11:55,100\n2026-11-03 오전 12:00,99\n', [100, 99])[1].t, at(2026, 11, 3, 0, 0));
  same('2026-11-02 00:00,100\n2026-11-02 00:05,105\n2026-11-02 00:10,110\n', [100, 105, 110]); same('id,when,glucose\n1,2026-11-02 00:00,100\n2,2026-11-02 00:05,105\n', [100, 105]);
  assert.equal(same('Datum;Uhrzeit;Zucker\n02.11.26;00:00;100\n02.11.26;00:05;105\n', [100, 105])[0].t, T0); same('ts,sgv\n1793500000,100\n1793500300,105\n', [100, 105]);
});
test('files that are not a sensor record are refused with the reason, never guessed at', () => {
  const why = t => GS.problem(GS.parseCSV(t)), no = /no date, time and glucose columns/;
  for (const t of ['', 'hello', 'name,age\nA,52\nB,61\n', 'date,weight\n2026-11-02 00:00,80\n2026-11-03 00:00,81\n', 'date,time,glucose,insulin\n', 'date,glucose\n2026-11-02,100\n2026-11-03,105\n', '1,100\n2,105\n3,110\n']) assert.match(why(t), no, t);
  assert.match(why(csv(Array.from({ length: 60 }, (_, i) => ({ t: T0 + i * 360 * MIN, g: 130 })))), /about 4 readings a day/); // four fingersticks a day used to read as "84% wear"
  assert.equal(why(csv(GS.simulate(1, 1))), '');
});
test('the newest reading always survives thinning, and at the same minute the lower one is kept', () => {
  const one = GS.parseCSV(csv(Array.from({ length: 604 }, (_, i) => ({ t: T0 + i * MIN, g: i < 603 ? 90 : 62 })))); assert.equal(one.at(-1).g, 62); assert.equal(one.at(-1).t, T0 + 603 * MIN); assert.equal(WN.now(one).low, true); assert.equal(GS.inferStep(one), 5);
  const two = GS.parseCSV(csv([...Array.from({ length: 40 }, (_, i) => ({ t: T0 + i * 5 * MIN, g: 75 })), { t: T0 + 196.5 * MIN, g: 66 }])); assert.equal(two.at(-1).g, 66);
  assert.equal(GS.parseCSV(csv([{ t: T0, g: 100 }, { t: T0 + 5 * MIN, g: 80 }, { t: T0 + 5 * MIN, g: 64 }])).at(-1).g, 64);
});
const libre = (stored, scan) => GS.parseCSV('Glucose Data,Generated on,02-11-2026,Generated by,X\nDevice,Serial Number,Device Timestamp,Record Type,Historic Glucose mg/dL,Scan Glucose mg/dL\n' + [...stored.map((v, i) => `L,1,${dmy(T0 + i * 15 * MIN)},0,${v},`), ...(scan ? [`L,1,${dmy(T0 + scan[0] * MIN)},1,,${scan[1]}`] : [])].join('\n'));
test('a LibreView scan after the last stored value is the latest reading, at any minute, but never across a gap', () => {
  const low = libre([120, 110, 100, 90], [52, 63]); assert.deepEqual(low.latest, { t: T0 + 52 * MIN, g: 63 }); assert.equal(low.length, 4); assert.equal(WN.now(low).low, true);
  assert.equal(libre([120, 110, 100, 90], [40, 63]).latest, undefined); // older than the last stored value
  for (let k = 1; k < 15; k++) { const w = WN.now(libre([160, 150, 140, 130, 120], [60 + k, 78])); assert.equal(w.now, 78, `scan ${k} min later`); assert.ok(w.alert && w.prev >= 119 && w.prev <= 130, `${k}: ${w.prev}`); }
  const mid = WN.now(libre([160, 145, 130], [38, 100])); assert.equal(mid.est, true); assert.equal(Math.round(mid.prev), 137); // 23 min after midnight lies between the values at 15 and 30 min
  assert.equal(WN.now(libre([160, 150], [90, 78])), null);
});
test('a page with a newer scan never shows the older forecast when the scan is low, falling or after a gap', () => {
  const html = fs.readFileSync(path.join(__dirname, '../app/index.html'), 'utf8'); assert.ok(html.includes('fc = rs.latest && (!w || risky(w)) ? null : GS.forecast(model, L)')); assert.ok(html.includes('const risky = w => !!w && (w.alert || w.risk >= 0.1)'));
});
test('sparse data is low wear, not a slow sensor; GRI 20 is zone A and 21 is zone B', () => {
  const hourly = Array.from({ length: 24 * 14 }, (_, i) => ({ t: T0 + i * 60 * MIN, g: 120 })); assert.equal(GS.inferStep(hourly), 15); assert.ok(GS.metrics(hourly).wear < 30);
  const z = (hi, n = 100) => GS.metrics([...Array(n - hi).fill(120), ...Array(hi).fill(200)].map((v, i) => ({ t: T0 + i * 5 * MIN, g: v }))); assert.deepEqual([z(25).gri, z(25).griZone], [20, 'A']); assert.equal(z(27).griZone, 'B'); assert.equal(z(0).griZone, 'A'); assert.equal(z(100).griZone, 'D');
});
test('a change from a 15-minute to a 5-minute sensor: both halves count the same', () => {
  const s = GS.simulate(28, 7), mid = s.at(-1).t - 14 * 1440 * MIN, mix = s.filter((r, i) => r.t > mid || i % 3 === 0), m = GS.metrics(mix), all = GS.metrics(s);
  assert.equal(m.step, 15); assert.ok(Math.abs(m.tir - all.tir) < 1, `${m.tir} ${all.tir}`); assert.ok(m.wear > 95 && m.wear <= 100);
  const hi = mix.map(r => { const d = new Date(r.t); return { t: r.t, g: r.t > mid && d.getHours() === 19 && d.getMinutes() < 45 ? 220 : Math.min(170, r.g) }; }); assert.equal(GS.patterns(hi).find(p => p.kind === 'high' && p.part === 'evening').hits, 0); // 45 min used to pass for 2 h
  assert.equal(GS.change(mix.filter(r => r.t <= mid || new Date(r.t).getHours() < 6)), null); // a quarter of each day is not a covered day
  const gaps = s.filter((_, i) => i % 7 < 4); assert.equal(GS.even(gaps).rs.length, gaps.length); // a 5-minute sensor with gaps is left alone
});
test('treatment advice is flagged; a mention is only named; the built-in texts hold no treatment word', () => {
  for (const s of ['Take 15 g of fast-acting carbohydrate before bed.', 'Eat a bedtime snack to avoid night lows.', 'Change the insulin-to-carb ratio at breakfast.', 'Skip the correction bolus at night.', 'Move the evening dose earlier.', 'Consider switching to a closed-loop pump.', 'Switch to degludec.', 'Set a higher glucose target on the pump.', 'Give glucagon.', 'Halve the basal rate overnight.', 'Consider a GLP-1 receptor agonist.', 'Drink juice at 90 mg/dL.']) assert.equal(GS.safetyFlags(s).length, 1, s);
  assert.deepEqual(GS.safetyFlags('Lows cluster at night. Consider a bedtime snack.'), ['Consider a bedtime snack.']);
  const q = 'The JSON does not say whether insulin was given.'; assert.deepEqual(GS.safetyFlags(q), []); assert.deepEqual(GS.treatmentWords(q), ['insulin']);
  const rs = GS.simulate(14, 7), M = GS.metrics(rs); assert.deepEqual(GS.treatmentWords(GS.narrative(GS.llmSummary(M, rs, null))), []); assert.deepEqual(GS.brief(rs, M).patterns.flatMap(p => GS.safetyFlags(p.question)), []);
});
test('a language model reply that is cut off, refused or empty is an error, never a short summary', async () => {
  const keep = { ...process.env }, real = global.fetch; Object.assign(process.env, { ANTHROPIC_API_KEY: 'x', OPENAI_API_KEY: 'x', GEMINI_API_KEY: 'x' }); const { narrate } = require('../scripts/llm.js');
  const ask = (p, d) => { global.fetch = async () => ({ ok: true, json: async () => d }); return narrate(p, 'rules', {}).then(r => r.text); };
  const C = (text, stop_reason) => ({ content: text ? [{ type: 'thinking', thinking: '' }, { type: 'text', text }] : [], stop_reason }), O = (text, status, reason) => ({ status, incomplete_details: reason && { reason }, output: text ? [{ content: [{ type: 'output_text', text }] }] : [{ content: [{ type: 'refusal', refusal: 'no' }] }] }), G = (text, finishReason) => ({ candidates: [{ content: { parts: text ? [{ text }] : [] }, finishReason }] });
  try {
    assert.equal(await ask('claude', C('Fine.', 'end_turn')), 'Fine.'); assert.equal(await ask('openai', O('Fine.', 'completed')), 'Fine.'); assert.equal(await ask('gemini', G('Fine.', 'STOP')), 'Fine.');
    for (const [p, d] of [['claude', C('Half', 'max_tokens')], ['openai', O('Half', 'incomplete', 'max_output_tokens')], ['gemini', G('Half', 'MAX_TOKENS')]]) await assert.rejects(ask(p, d), /cut off/, p);
    for (const [p, d] of [['claude', C('', 'refusal')], ['claude', C('', 'end_turn')], ['openai', O('', 'completed')], ['gemini', { promptFeedback: { blockReason: 'SAFETY' } }], ['gemini', G('', 'STOP')]]) await assert.rejects(ask(p, d), /did not finish|no text/, p);
  } finally { global.fetch = real; for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY']) keep[k] === undefined ? delete process.env[k] : (process.env[k] = keep[k]); }
});
test('the command line says why a file cannot be used', () => {
  const f = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'gs-')), 'bad.csv'); fs.writeFileSync(f, 'name,age\nA,52\n');
  const r = require('child_process').spawnSync('node', [path.join(__dirname, '../scripts/evaluate.js'), f], { encoding: 'utf8' }); fs.rmSync(path.dirname(f), { recursive: true }); assert.equal(r.status, 1); assert.match(r.stderr, /cannot be used: no date, time and glucose columns/); assert.doesNotMatch(r.stderr, /at .*\.js:/);
});
