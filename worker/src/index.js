// api-demo class proxy: browser -> this Worker -> OpenAI.
// The OpenAI key and the class code are Worker secrets; the page never sees the key.
// POST /chat: one model call (needs X-Class-Code). GET /status: is the code valid, calls used today.
// One SQLite Durable Object ("Gate") counts the class's calls per day and caches identical requests.
import { DurableObject } from 'cloudflare:workers';

// ─── Constants ───
const MAX_BODY_BYTES = 20_000;
const MAX_CONTENT_CHARS = 4_000;
const CACHE_DAYS = 7;
const UPSTREAM_TIMEOUT_MS = 40_000;
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

// ─── Helpers ───
const listVar = v => String(v || '').split(',').map(s => s.trim()).filter(Boolean);
const numVar = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
const today = () => new Date().toISOString().slice(0, 10);

function corsHeaders(req, env) {
  const origin = req.headers.get('origin');
  const h = { 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Class-Code', 'Access-Control-Max-Age': '86400', 'Vary': 'Origin' };
  if (origin && (listVar(env.ALLOWED_ORIGINS).includes(origin) || LOCAL_ORIGIN.test(origin) || origin === 'null')) h['Access-Control-Allow-Origin'] = origin;
  return h;
}
const json = (req, env, status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...corsHeaders(req, env) } });

function sameCode(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const codeOk = (env, code) => !!code && listVar(env.CLASS_CODE).some(c => sameCode(c, code));

async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Validate the page's body and build the one sent to OpenAI. Returns {error} or {body}.
function buildUpstream(input, env) {
  if (!input || typeof input !== 'object') return { error: 'bad_request' };
  if (!listVar(env.ALLOWED_MODELS).includes(input.model)) return { error: 'model_not_allowed' };
  const msgs = input.messages;
  if (!Array.isArray(msgs) || !msgs.length || msgs.length > numVar(env.MAX_MESSAGES, 6)) return { error: 'bad_request' };
  for (const m of msgs) {
    if (!m || !['system', 'user', 'assistant'].includes(m.role) || typeof m.content !== 'string') return { error: 'bad_request' };
    if (m.content.length > MAX_CONTENT_CHARS) return { error: 'too_large' };
  }
  const cap = numVar(env.MAX_TOKENS, 400);
  const asked = parseInt(input.max_completion_tokens ?? input.max_tokens, 10) || cap;
  return { body: { model: input.model, messages: msgs.map(m => ({ role: m.role, content: m.content })), max_completion_tokens: Math.min(cap, Math.max(1, asked)) } };
}

// ─── Durable Object: daily call count + cache ───
export class Gate extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS usage (day TEXT PRIMARY KEY, calls INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS cache (hash TEXT PRIMARY KEY, body TEXT NOT NULL, ts INTEGER NOT NULL);`);
  }
  used(day) { const r = this.ctx.storage.sql.exec('SELECT calls FROM usage WHERE day = ?', day).toArray()[0]; return r ? r.calls : 0; }
  // Cache lookup, limit check and reservation in one step, so parallel calls cannot all slip under the limit.
  async begin(day, hash, limit) {
    const sql = this.ctx.storage.sql;
    const row = sql.exec('SELECT body, ts FROM cache WHERE hash = ?', hash).toArray()[0];
    if (row && Date.now() - row.ts < CACHE_DAYS * 864e5) return { cached: row.body, calls: this.used(day) };
    if (this.used(day) >= limit) return { blocked: true, calls: this.used(day) };
    sql.exec('INSERT INTO usage (day, calls) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET calls = calls + 1', day);
    return { calls: this.used(day) };
  }
  // A failed upstream call gives its reserved call back; a good one may be cached.
  async finish(day, ok, hash, body) {
    const sql = this.ctx.storage.sql;
    if (!ok) sql.exec('UPDATE usage SET calls = MAX(0, calls - 1) WHERE day = ?', day);
    else if (hash && body && body.length <= 64_000) sql.exec('INSERT OR REPLACE INTO cache (hash, body, ts) VALUES (?, ?, ?)', hash, body, Date.now());
    if (Math.random() < 0.02) sql.exec('DELETE FROM cache WHERE ts < ?', Date.now() - CACHE_DAYS * 864e5);
    return this.used(day);
  }
}

// ─── Handlers ───
async function handleChat(req, env) {
  if (!env.CLASS_CODE || !env.OPENAI_API_KEY) return json(req, env, 500, { error: 'not_configured' });
  if (!codeOk(env, req.headers.get('x-class-code'))) return json(req, env, 401, { error: 'bad_code' });
  if (+req.headers.get('content-length') > MAX_BODY_BYTES) return json(req, env, 400, { error: 'too_large' });
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return json(req, env, 400, { error: 'too_large' });
  let input; try { input = JSON.parse(raw); } catch (e) { return json(req, env, 400, { error: 'bad_request' }); }
  const { error, body } = buildUpstream(input, env);
  if (error) return json(req, env, 400, { error });

  const payload = JSON.stringify(body), hash = await sha256(payload), day = today();
  const limit = numVar(env.DAILY_CALLS, 600);
  const gate = env.GATE.getByName('class');
  const pre = await gate.begin(day, hash, limit);
  if (pre.cached) { const out = JSON.parse(pre.cached); out.api_demo = { cached: true, calls: pre.calls, limit }; return json(req, env, 200, out); }
  if (pre.blocked) return json(req, env, 429, { error: 'daily_limit', calls: pre.calls, limit });

  let up, text = '';
  try {
    up = await fetch(env.UPSTREAM_URL, { method: 'POST', body: payload, headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${env.OPENAI_API_KEY}` }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    text = await up.text();
  } catch (e) { await gate.finish(day, false); return json(req, env, 502, { error: 'upstream', status: 0 }); }
  let out; try { out = JSON.parse(text); } catch (e) { out = null; }
  if (!up.ok || !out || !Array.isArray(out.choices)) {
    await gate.finish(day, false);
    return json(req, env, 502, { error: 'upstream', status: up.status, detail: out && out.error ? String(out.error.message || '').slice(0, 300) : '' });
  }
  const calls = await gate.finish(day, true, hash, text);
  out.api_demo = { cached: false, calls, limit };
  return json(req, env, 200, out);
}

async function handleStatus(req, env) {
  if (!env.CLASS_CODE) return json(req, env, 500, { error: 'not_configured' });
  if (!codeOk(env, req.headers.get('x-class-code'))) return json(req, env, 401, { error: 'bad_code' });
  const calls = await env.GATE.getByName('class').used(today());
  return json(req, env, 200, { ok: true, calls, limit: numVar(env.DAILY_CALLS, 600), models: listVar(env.ALLOWED_MODELS) });
}

export default {
  async fetch(req, env, ctx) {
    const { pathname } = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req, env) });
    if (pathname === '/chat' && req.method === 'POST') {
      // Finish the call even if the page gives up, so the reservation is settled.
      const res = handleChat(req, env);
      ctx.waitUntil(res.catch(() => {}));
      return res;
    }
    if (pathname === '/status' && req.method === 'GET') return handleStatus(req, env);
    return json(req, env, 404, { error: 'not_found' });
  },
};
