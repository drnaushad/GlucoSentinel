// Provider adapters (REST, no SDKs). Keys and model IDs come from environment variables only.
const PROVIDERS = {
  claude: {
    key: 'ANTHROPIC_API_KEY', model: process.env.ANTHROPIC_MODEL || 'claude-fable-5-2',
    async call(key, model, system, user) {
      const d = await post('https://api.anthropic.com/v1/messages',
        { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        { model, max_tokens: 800, system, messages: [{ role: 'user', content: user }] });
      return d.content.filter(c => c.type === 'text').map(c => c.text).join('');
    }
  },
  openai: {
    key: 'OPENAI_API_KEY', model: process.env.OPENAI_MODEL || 'gpt-6.3-astra',
    async call(key, model, system, user) {
      const d = await post('https://api.openai.com/v1/responses', { Authorization: `Bearer ${key}` },
        { model, instructions: system, input: user });
      return d.output_text ?? d.output.flatMap(o => o.content || []).filter(c => c.type === 'output_text').map(c => c.text).join('');
    }
  },
  gemini: {
    key: 'GEMINI_API_KEY', model: process.env.GEMINI_MODEL || 'gemini-4-argon',
    async call(key, model, system, user) {
      const d = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { 'x-goog-api-key': key },
        { system_instruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }] });
      return (d.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
    }
  }
};

async function post(url, headers, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status} ${d.error?.message || res.statusText}`);
  return d;
}

const available = () => Object.fromEntries(Object.entries(PROVIDERS).map(([k, p]) => [k, { ready: !!process.env[p.key], model: p.model, env: p.key }]));

async function narrate(provider, system, summary, label = 'CGM summary') {
  const p = PROVIDERS[provider];
  if (!p) throw new Error(`Unknown provider ${provider}`);
  const key = process.env[p.key];
  if (!key) throw new Error(`${p.key} is not set`);
  const t = Date.now();
  const text = await p.call(key, p.model, system, `${label} (JSON):\n${JSON.stringify(summary, null, 1)}`);
  return { provider, model: p.model, text, ms: Date.now() - t };
}

module.exports = { PROVIDERS, available, narrate };
