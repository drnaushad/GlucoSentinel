const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '../app/index.html'), 'utf8'), between = (a, b) => { const i = html.indexOf(a); assert.ok(i > 0, a); return html.slice(i, html.indexOf(b, i)); };
test('safety texts stay in plain view after the redesign, not inside a closed section', () => {
  let open = html.slice(html.indexOf('<header'), html.indexOf('<script src')); open = open.replace(/<details[\s\S]*?<\/details>/g, '');
  for (const s of ['Research prototype, not a medical device', 'Do not use it to make treatment decisions', 'does not replace a CGM\'s own alarms', 'id="asof"', 'id="briefflags"']) assert.ok(open.includes(s), s);
  assert.equal(open.split('tends to run high').length, 3); // next to both two-number risk figures
  assert.ok(between('id="qout"', 'class="ckgrid"').includes('tends to run high'));
  assert.ok(html.includes("T.drift ? `Drift warning")); // shown even while that section is closed
});
test('the answer band turns red only for a low or an alert', () => {
  assert.ok(html.includes('.band .alert.on){--band:var(--alarm)}')); assert.equal(html.split('var(--alarm)').length, 2);
  assert.ok(html.includes("al.classList.toggle('on', low || fc.alert)") && html.includes("el.classList.toggle('on', low || alert)"));
});
test('installs as an app on the web link only, and the offline copy holds every file the page needs', () => {
  const app = f => path.join(__dirname, '../app', f), sw = fs.readFileSync(app('sw.js'), 'utf8'), M = JSON.parse(fs.readFileSync(app('manifest.json')));
  const files = JSON.parse(sw.match(/FILES = (\[.*?\])/)[1].replace(/'/g, '"')); for (const f of files) assert.ok(fs.existsSync(app(f)), f);
  for (const [, f] of html.matchAll(/<script src="([\w.-]+)">/g)) assert.ok(files.includes(f), f);
  for (const i of M.icons) { const b = fs.readFileSync(app(i.src)); assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, i.sizes); }
  assert.ok(html.includes("if (location.protocol === 'https:' && 'serviceWorker' in navigator && !window.claude) {")); assert.equal(html.split('serviceWorker.register').length, 2);
  assert.ok(!/<link[^>]+rel="?manifest/.test(html)); // a local copy asks for nothing
  for (const s of M.screenshots) { const b = fs.readFileSync(app(s.src)), [w, h] = [26, 28].map(i => b.readUInt16LE(i) & 0x3fff); assert.equal(`${w}x${h}`, s.sizes); assert.ok(Math.max(w, h) / Math.min(w, h) <= 2.3); } // Chrome's limit
  for (const s of M.shortcuts) assert.ok(html.includes(`id="v-${s.url.slice(3)}"`), s.url);
});
test('a dropped or opened file goes through the normal checks, and several files are never cut to one', () => {
  assert.ok(html.includes("el.files = T.files; el.dispatchEvent(new Event('change'))") && html.includes("if (F.length > 1) location.hash = '#clinic'"));
});
test('the About text matches the results and the citation file', () => {
  const root = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), about = between('<div class="about np">', '<details>'), cff = root('CITATION.cff'), g = JSON.parse(root('results/stage4-digits.json')).main.gainOverLine[0];
  assert.ok(about.includes(`${(100 * g).toFixed(1)} percentage points more lows`) && about.includes('not confirmed') && about.includes('No benefit to patients has been shown'));
  assert.ok(about.includes(`doi.org/${cff.match(/^doi: (.+)$/m)[1]}`) && about.includes(`version ${cff.match(/^version: (.+)$/m)[1]}`));
  for (const [id] of cff.replace(/\n +/g, ' ').matchAll(/osf\.io\/\w+/g)) for (const t of [about, root('app/about.html')]) assert.ok(t.includes(`https://${id}"`), id);
  const n = Object.values(JSON.parse(root('results/who.json')).cohorts); assert.ok(about.includes(`${n.length} data sets with ${n.reduce((t, c) => t + c.people, 0).toLocaleString('en-US')} people`));
});
test('the project website shows the numbers of the result files, with their limits', () => {
  const R = f => JSON.parse(fs.readFileSync(path.join(__dirname, '../results', f))), w = fs.readFileSync(path.join(__dirname, '../app/about.html'), 'utf8'), P = R('benchmark.json').pooled['all19|day8'], pc = x => Math.round(100 * x);
  const arms = [...w.matchAll(/<b class="n">(\d+)<\/b>.*?<div class="dots"[^>]*>(.*?)<\/div>/g)].map(m => [+m[1], m[2].split('<i></i>').length - 1, m[2].split('<i class="m">').length - 1]);
  assert.deepEqual(arms, ['alarm80', 'lineTuned', 'ownBig'].map(m => pc(P.level[m].caught80.meta.est)).map(n => [n, n, 100 - n])); assert.ok(w.includes(`${P.cohorts} groups of people and ${P.lows.toLocaleString('en-US')} lows`));
  assert.deepEqual(P.minus['ownBig|lineTuned'].caught80.meta.pi.map(pc), [-1, 12]); assert.ok(w.includes('about −1 to 12'));
  const E = R('depth-early.json').caught.notice30, C = Object.values(R('who.json').cohorts), S = C.map(c => c.whiteNonHispanic).filter(Boolean), sum = (L, k) => L.reduce((t, x) => t + x[k], 0);
  assert.ok(w.includes(`flagged ${pc(E.ownBig.meta.est)} of 100 lows at least 30 minutes ahead, and a trend alert ${pc(E.trendEarly.meta.est)}`)); assert.ok(w.includes(`${sum(C, 'people').toLocaleString('en-US')} people`) && w.includes(`${pc(sum(S, 'n') / sum(S, 'known'))}% of people were non-Hispanic White`));
  const V = R('stage5-checks.json').unrounded.flagged; assert.ok(w.includes(`in 21 new people. There it was ${pc(V.ownBig[0])} against ${pc(V.trendEarly[0])}, which met our rule only just`)); assert.equal(R('stage5.json').verdict, 'confirmed');
  assert.ok(w.includes(`${(100 * R('stage4-digits.json').main.gainOverLine[0]).toFixed(1)} more lows`));
  for (const t of ['not confirmed', 'not a medical device', 'We have not shown that it helps patients', 'did not catch more lows', 'not yet peer reviewed']) assert.ok(w.includes(t), t);
  assert.ok(!/<script/.test(w)); // no code, no tracking
});
test('the public page makes no request to the local server', () => { assert.equal(html.split("fetch('api/providers')").length, 2); assert.ok(html.includes(".test(location.hostname) ? fetch('api/providers') : Promise.reject())")); });
