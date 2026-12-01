# Jak działa API / How an API works

Single-file edulab app (PL/EN) that teaches what an API is by calling three real services:

- **Open-Meteo** (weather, free, no key) – a request is an address with parameters.
- **NBP API** (exchange rates) – an error is an answer too (`404 Brak danych` on a Sunday).
- **OpenAI** (`gpt-6-luna`, via the class Worker in `worker/`: class code required, key stays server-side) – POST body, tokens, why keys never go into a page.
- **Combine APIs** – the model answers from fresh weather and NBP data instead of guessing.

Open `index.html` (works from `file://`) or serve the folder.

## Tests

```bash
python3 -m http.server 8822 &
CLASS_CODE=$(cat worker/class-code.secret) PLAYWRIGHT=/path/to/playwright/index.mjs node tests/probe.mjs http://localhost:8822/
```

The probe uses the real APIs and makes 6 paid AI calls per run.

## Before publishing

AI calls need the class code (see `worker/README.md`); the Worker caps the class at 600 calls a day.
