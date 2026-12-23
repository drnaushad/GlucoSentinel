#!/usr/bin/env node
/* Local server: serves app/ and proxies LLM calls so API keys never reach the browser.
   ANTHROPIC_API_KEY=... OPENAI_API_KEY=... GEMINI_API_KEY=... node scripts/server.js   → http://127.0.0.1:8000 */
const http = require('http'), fs = require('fs'), path = require('path');
const { available, narrate } = require('./llm.js');
const { NARRATIVE_PROMPT } = require('../app/core.js'), { PROPOSE_PROMPT } = require('../app/evidence.js');
const ROOT = path.resolve(__dirname, '../app'), PORT = +process.env.PORT || 8000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/providers') return send(res, 200, available());
  if (url.pathname === '/api/narrate' && req.method === 'POST') {
    let raw = '';
    for await (const c of req) { raw += c; if (raw.length > 50000) return send(res, 413, { error: 'Payload too large' }); }
    try {
      const { provider, summary } = JSON.parse(raw);
      return send(res, 200, await narrate(provider, NARRATIVE_PROMPT, summary));
    } catch (e) { return send(res, 502, { error: e.message }); }
  }
  // A language model may nominate one sentence from one abstract; the browser re-runs every gate on it.
  if (url.pathname === '/api/propose' && req.method === 'POST') {
    let raw = '';
    for await (const c of req) { raw += c; if (raw.length > 50000) return send(res, 413, { error: 'Payload too large' }); }
    try {
      const { provider, ...input } = JSON.parse(raw), r = await narrate(provider, PROPOSE_PROMPT, input, 'Question and abstract');
      return send(res, 200, { quote: JSON.parse((r.text.match(/\{[\s\S]*\}/) || ['{}'])[0]).quote || '', model: r.model });
    } catch (e) { return send(res, 502, { error: e.message }); }
  }
  const file = path.resolve(ROOT, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
  if (!file.startsWith(ROOT + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
  fs.readFile(file, (err, buf) => err ? send(res, 404, 'Not found', 'text/plain') : send(res, 200, buf, TYPES[path.extname(file)] || 'application/octet-stream'));
}).listen(PORT, '127.0.0.1', () => {
  const a = available();
  console.log(`GlucoSentinel on http://127.0.0.1:${PORT}`);
  for (const [k, v] of Object.entries(a)) console.log(`  ${k.padEnd(7)} ${v.ready ? 'ready' : 'off  '}  ${v.model}  (${v.env})`);
});
