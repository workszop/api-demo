# Jak działa API / How an API works

Single-file edulab app (PL/EN) that teaches what an API is by calling three real services:

- **Open-Meteo** (weather, free, no key) – a request is an address with parameters.
- **NBP API** (exchange rates) – an error is an answer too (`404 Brak danych` on a Sunday).
- **OpenAI** (`gpt-6-luna`, via the edulab Worker proxy, key stays server-side) – POST body, tokens, why keys never go into a page.
- **Combine APIs** – the model answers from fresh weather and NBP data instead of guessing.

Open `index.html` (works from `file://`) or serve the folder.

## Tests

```bash
python3 -m http.server 8822 &
PLAYWRIGHT=/path/to/playwright/index.mjs node tests/probe.mjs http://localhost:8822/
```

The probe uses the real APIs and makes 6 paid AI calls per run.

## Before publishing

AI calls are billed to the proxy owner. For a public page use a class code, the free Gemini model, or a visitor's own key.
