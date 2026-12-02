> **DEPRECATED (2026-12-02).** The app now uses the shared edu-gateway Worker (see the edu-gateway repo).
> This Worker (`api-demo-api`) is no longer called by the page and stays deployed only as a fallback.
> Do not delete it before 2026-12-09 (then `npx wrangler delete api-demo-api`, after asking the owner).
> Note: `worker/class-code.secret` now holds the edu-gateway EDU- code, not this Worker's code.

# api-demo-api – class proxy for the AI steps

The page (`index.html`) calls OpenAI through this Cloudflare Worker. The OpenAI key and the class code
are Worker secrets; the page never sees the key. Students type the class code in the AI step.

- `POST /chat` – OpenAI chat body `{model, messages, max_completion_tokens}`; header `X-Class-Code`.
  Model must be on `ALLOWED_MODELS` (`gpt-6-luna`), answers capped at `MAX_TOKENS` (400),
  at most `MAX_MESSAGES` (6) text messages of up to 4000 characters.
  Response: OpenAI's chat completion plus `api_demo: {cached, calls, limit}`.
- `GET /status` – header `X-Class-Code`; `{ok, calls, limit, models}` or 401 `bad_code`.
- Daily limit for the whole class: `DAILY_CALLS` (600) per UTC day, all codes together; 429 `daily_limit`.
  A call is reserved before it goes to OpenAI and given back if OpenAI fails.
- Identical requests are answered from a 7-day cache in the Durable Object and are not counted,
  so a class asking the same default question pays once.
- CORS: `ALLOWED_ORIGINS` (api.warsztaty-ai.com, workszop.github.io), any localhost port and `file://` pages.

## Deploy

```bash
cd worker
npx wrangler deploy
npx wrangler secret put OPENAI_API_KEY   # paste the key when prompted
npx wrangler secret put CLASS_CODE       # one code, or several: code1,code2
```

The current class code is in `worker/class-code.secret` (git-ignored, mode 600).
Change it after a class with `npx wrangler secret put CLASS_CODE` (takes effect at once).
Raise or lower the limit: edit `DAILY_CALLS` in `wrangler.toml` and `npx wrangler deploy`.

```bash
curl -s https://api-demo-api.andrzey-jankowski.workers.dev/status -H "X-Class-Code: <code>"
```

The app uses `https://api-demo-api.andrzey-jankowski.workers.dev`; open it with `?ai=<url>` to use another Worker.
