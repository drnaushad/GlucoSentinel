const test = require('node:test'), assert = require('node:assert'), path = require('path'), { spawn } = require('child_process');
test('local server serves the app, blocks path traversal, refuses a proposal without a key', async () => {
  const env = { ...process.env, PORT: '8137', ANTHROPIC_API_KEY: '', OPENAI_API_KEY: '', GEMINI_API_KEY: '' };
  const p = spawn('node', [path.join(__dirname, '../scripts/server.js')], { env });
  try {
    await new Promise(r => p.stdout.once('data', r));
    const u = 'http://127.0.0.1:8137', html = await (await fetch(u + '/')).text();
    assert.ok(html.startsWith('<!DOCTYPE html>'));
    for (const f of ['core.js', 'evidence.js', 'evidence-library.js']) assert.ok((await (await fetch(`${u}/${f}`)).text()).startsWith('/*'), f);
    assert.notEqual((await fetch(u + '/..%2fpackage.json')).status, 200);
    assert.equal((await fetch(u + '/api/propose', { method: 'POST', body: JSON.stringify({ provider: 'claude' }) })).status, 502);
  } finally { p.kill(); }
});
