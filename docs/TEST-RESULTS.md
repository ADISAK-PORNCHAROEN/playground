# Verification results

Run date: 2026-11-29 (Asia/Bangkok)

## Passed

- `npm run lint`
- `npx tsc --noEmit`
- `npm run build` with the owner-only and durable workspace flags enabled in the ignored local environment
- `npm audit --omit=dev`: 0 production dependency vulnerabilities reported
- `npm run test:unit` with the isolated PostgreSQL, MinIO and live OCR checks enabled: 37 passed, 0 failed, 0 skipped
- `npx playwright test tests/e2e/workbench.spec.ts`: 6 passed across desktop and mobile; public service discovery, module navigation and Thai locale persistence
- `node tests/support/run-auth-e2e.mjs --secure`: 3 passed in a temporary Keycloak realm; owner sign-in, local sign-out/session clearing and intruder denial; the realm was removed
- `node tests/support/run-auth-e2e.mjs --worker --secure`: live OCR upload, background processing after leaving the module, result/history reopen, per-page edit persistence, stale revision rejection, TXT download, delete and sign-out; isolated schema, bucket, upstream job and realm cleanup completed
- `node tests/support/run-auth-e2e.mjs --stt --secure`: generated speech WAV processed by the deployed STT API using turbo; transcript reopened, edits persisted without changing the original, stale revision rejected, audio loaded, TXT and available SRT exports downloaded, then app/object/upstream deletion was confirmed; isolated schema, bucket and realm cleanup completed
- `node tests/support/run-auth-e2e.mjs --chat-mock --secure`: 2 passed; conversation persistence, reopening, context forwarding and a simulated upstream failure without a false answer
- STT deletion probe against a random nonexistent ID: invalid bearer token returned 401; configured local token returned 404. No existing STT job was targeted.

All integration and E2E data was synthetic and scoped to a generated test schema, bucket, realm, or upstream job. The fixtures removed the resources they created.

## Failed or unavailable

- `node tests/support/run-auth-e2e.mjs --chat --secure`: the real Chat provider returned HTTP 502 on the first message, so the second live conversation test did not run. The mock E2E pass does not replace this live failure.
- Chat attachment persistence is not implemented in the durable conversation flow. The UI discloses this limitation.
- Provider data-retention terms have not been verified; do not use sensitive content in Chat until that is resolved.
- Sign-out clears the local Auth.js session; it does not explicitly terminate the Keycloak SSO session.
- OCR partial-page failure was not exercised against the live OCR service. Unit tests cover partial-result handling.
- Restart recovery and expiry are verified with isolated PostgreSQL lease/recovery integration tests; a process-kill/restart against a live upstream job was not run.
- Authenticated mobile service journeys were not run. Mobile browser coverage is limited to module navigation, sidebar use, and language persistence.
- OCR/STT review editing and playback controls were tested in the desktop browser only; mobile-specific editor behavior remains unverified.
- OCR page editing/conflict handling and STT segment editing, audio seeking and TXT/SRT export remain unfinished.
- History search/status filters and duplicate-upload detection remain unfinished.

## Runtime

The local ignored `.env.local` enables `AUTH_ENFORCE_OWNER=true` and `NEXT_PUBLIC_WORKBENCH_DURABLE=1`. Migration `0300_stt_edits.sql` was applied to the local `app` schema so transcript review works there. The Next.js app is available at `http://localhost:3100`; `/workbench` redirects to Keycloak when signed out. The Node worker is a separate background process and must be restarted after a machine restart (`npm run worker`).

The repository is private. The GitHub default branch is `master` (there is no `main` branch). No GitHub issue is considered fully complete solely because its build or partial E2E checks passed.
