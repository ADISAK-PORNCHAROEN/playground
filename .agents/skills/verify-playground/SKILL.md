---
name: verify-playground
description: Verify Playground browser navigation and isolated Chat, OCR and STT workflows.
---

# Verify Playground

## Launch and doctor

Run `npx playwright test tests/e2e/workbench.spec.ts`. Playwright starts its own Next.js server on 127.0.0.1:3199 with an isolated dummy database and Basic demo credentials; it stops the server it started. A successful run confirms the landing page, module navigation and language persistence at desktop and mobile sizes. Port 3199 must be free. Do not reuse a user's server.

## Drive and evidence

Use the feature map in `features/README.md`. For authenticated journeys use `node tests/support/run-auth-e2e.mjs --chat-mock --secure`, `--worker --secure`, or `--stt --secure`. The helper creates an isolated realm, database schema and bucket and removes those plus its own upstream jobs. Credentials belong in ignored `.env.local`. `--mobile` selects the mobile project. Preserve command output outside the repo at `$env:TEMP/playground-verification/`, and report skips and failures. Mock Chat does not prove the live provider. Screenshots and traces can contain private data, so generate them only with synthetic fixtures and store them in a user-approved evidence directory.

## Cleanup

Let the helper exit normally so its cleanup runs. It prints confirmation only after removing its generated resources. If cleanup fails, record the reported fixture identifier and resolve it without touching other data. Do not kill processes by name or remove a user's data.
