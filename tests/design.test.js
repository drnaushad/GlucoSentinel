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
});
test('the About text matches the results and the citation file', () => {
  const root = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), about = between('<div class="about np">', '<details>'), cff = root('CITATION.cff'), g = JSON.parse(root('results/stage4-digits.json')).main.gainOverLine[0];
  assert.ok(about.includes(`${(100 * g).toFixed(1)} percentage points more lows`) && about.includes('not confirmed') && about.includes('No benefit to patients has been shown'));
  assert.ok(about.includes(`doi.org/${cff.match(/^doi: (.+)$/m)[1]}`) && about.includes(`version ${cff.match(/^version: (.+)$/m)[1]}`));
  const n = Object.values(JSON.parse(root('results/who.json')).cohorts); assert.ok(about.includes(`${n.length} data sets with ${n.reduce((t, c) => t + c.people, 0).toLocaleString('en-US')} people`));
});
