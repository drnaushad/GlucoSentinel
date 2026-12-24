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
