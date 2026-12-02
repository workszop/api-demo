# Jak działa API / How an API works

Single-file edulab app (PL/EN) that teaches what an API is by calling three real services:

- **Open-Meteo** (weather, free, no key) – a request is an address with parameters.
- **NBP API** (exchange rates) – an error is an answer too (`404 Brak danych` on a Sunday).
- **OpenAI** (`gpt-6-luna`, via the shared edu-gateway Worker (`https://edu-gateway.andrzey-jankowski.workers.dev`, app `api-demo`): class code exchanged once for a session token, key stays server-side) – POST body, tokens, why keys never go into a page.
- **Combine APIs** – the model picks which API to call (weather or NBP) as structured JSON, the app makes the call, the model answers from the result (tool calling without the `tools` parameter, which the gateway does not forward).

Open `index.html` (works from `file://`) or serve the folder.

## Tests

```bash
python3 -m http.server 8822 &
CLASS_CODE=$(cat worker/class-code.secret) PLAYWRIGHT=/path/to/playwright/index.mjs node tests/probe.mjs http://localhost:8822/
```

The probe uses the real APIs and makes about 10 paid AI calls per run.

## Before publishing

AI calls need an EDU- class code (see the edu-gateway repo; the current one is in `worker/class-code.secret`, git-ignored). The code carries its own request/token budget. `?code=<code>` in the page URL activates it automatically. The old `worker/` proxy is deprecated.
