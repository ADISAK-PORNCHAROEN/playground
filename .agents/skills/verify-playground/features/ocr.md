# OCR

## Sub-features
Submit a synthetic image, leave the page, reopen the result, edit and export it.

## How to get to it (user POV)
Sign in and choose Document OCR.

## Driving it with Playwright
Run `node tests/support/run-auth-e2e.mjs --worker --secure`. Verify completion, persisted edit, stale edit rejection and cleanup.

## Gotchas
Requires the configured live OCR service and isolated test storage; no production file is needed.
