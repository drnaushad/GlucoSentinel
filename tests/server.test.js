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
    // Another website in the same browser must not be able to spend the keys, and a malformed address must not stop the server.
    const raw = (path, headers, method = 'GET') => new Promise((ok, no) => require('http').request({ host: '127.0.0.1', port: 8137, path, method, headers }, r => { r.resume(); ok(r.statusCode); }).on('error', no).end(method === 'POST' ? '{"provider":"claude"}' : undefined));
    assert.equal(await raw('/api/narrate', { origin: 'https://evil.example' }, 'POST'), 403); assert.equal(await raw('/api/providers', { host: 'evil.example' }), 403); assert.equal(await raw('/api/narrate', { origin: 'http://127.0.0.1:8137' }, 'POST'), 502);
    assert.equal(await raw('/%', {}), 400); assert.equal(await raw('//', {}), 400); assert.equal(await raw('/', {}), 200);
  } finally { p.kill(); }
});
