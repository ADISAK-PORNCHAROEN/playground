# Verification results

## 2026-12-09 issue #5: persistent Chat attachment limits and provider contract

- `npm run test:unit`: 46 passed, 0 failed, 4 optional integration tests skipped.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed with the existing `@next/next/no-img-element` warning in `src/features/workbench/ocr-review.tsx`.
- `npm run build` with `AUTH_ENFORCE_OWNER=true` and `NEXT_PUBLIC_WORKBENCH_DURABLE=1`: passed on Next.js 16.4.6.
- `npm audit --omit=dev`: 0 production dependency vulnerabilities. `npm ci` reported 2 total dependency advisories (1 critical and 1 low); dependency files were not changed.
- `node tests/support/run-auth-e2e.mjs --chat-mock --secure` with the user-authorized local fixture environment loaded directly via `node --env-file`: 10 passed. The owner flow uploaded the generated PNG fixture, reopened it through the owner-only route, rejected a second attachment with HTTP 409 without adding messages, followed up on synthetic `CLOUD-7426` through the local mock, verified the visible provider/context limitations, and deleted the conversation. The same run checked owner sign-in, cross-user/non-owner access denial and origin protections. It removed its isolated database schema, MinIO bucket, and Keycloak realm.
- No live Chat/OCR provider request was made. The local provider endpoint had no listener, its owner scope and cleanup contract were not adequate for sensitive data, and the active provider billing tier could not be verified. Test content and the fixture were synthetic.

## 2026-12-09 authentication follow-up

- Tested the issue #2 / auth #17 patch from baseline `f40743ca1ad5fea3dd7b0ba70c48569d83772d50`.
- `node --import tsx --test tests/auth/origin.test.ts`: 2 passed, including missing and `null` Origin, trusted Referer fallback and foreign-origin rejection. The new regression failed against the baseline before the guard change.
- `npx playwright test tests/e2e/jobs-access.spec.ts --project=desktop`: 2 passed. Anonymous job, conversation history, OCR page, audio, transcript and attachment reads returned 401; missing and foreign Origin mutation attempts returned 403. The demo API assertions run separately when owner enforcement is enabled.
- `$env:AUTH_ENFORCE_OWNER='true'; npx playwright test tests/e2e/jobs-access.spec.ts --project=desktop`: 3 passed. The same anonymous routes and demo APIs returned 401, and missing or foreign source headers returned 403. This run used the synthetic local Auth.js configuration with no Keycloak session.
- `npm run test:unit`: 46 passed, 0 failed, 4 opt-in integration tests skipped.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed with the existing `@next/next/no-img-element` warning in `src/features/workbench/ocr-review.tsx`.
- `npm run test:e2e` without the owner-approved identity variables in this checkout: 12 passed, 0 failed, 20 skipped. The Keycloak and service journeys were skipped in that broad run; the secure Keycloak flow was run separately below.
- `node tests/support/run-auth-e2e.mjs --secure` with only the two Keycloak admin variables loaded from the owner-authorized STT worktree `.env.local`: 7 passed at the time of this run. It verified owner sign-in/session creation, sign-out/session clearing, a positive owner API control, and 40 owner-session CSRF attempts across ten mutation routes using missing source, foreign Origin, foreign Referer, and foreign Origin plus trusted Referer. The intruder's Keycloak login was denied; its following page, API and file requests were therefore anonymous and are not evidence of an authenticated non-owner session. The isolated Keycloak realm was removed; no database, OCR, or MinIO fixture was requested.
- `npm run build` with `AUTH_ENFORCE_OWNER=true` and `NEXT_PUBLIC_WORKBENCH_DURABLE=1`: passed.
- `npm audit --omit=dev`: 0 production dependency vulnerabilities.
- This checkout has no root `.env.local`; the approved fixture was read directly from the STT worktree and was not copied or changed. The auth-only run injected only the Keycloak admin username and password into its process and created then removed one uniquely named isolated realm. It did not read the database or object-store variables or perform database, OCR, or MinIO operations.

## 2026-12-09 review follow-up

- The owner-only Keycloak `signIn` and JWT callbacks reject non-owner identities before Auth.js can issue a session, so a provider-authenticated non-owner session is not reachable by design. The earlier denied-login test remains separate and is not described as authenticated coverage.
- Added a browser integration case that creates a cryptographically valid Auth.js-encrypted session token using the synthetic E2E secret, sets a non-owner subject, and reattaches the token before each boundary request. Auth.js returns a null session; four protected workbench pages redirect to sign-in; seven API reads and three private-file reads return 401. This proves that a validly encrypted non-owner token cannot pass the application's callbacks and authorization checks; it is not a Keycloak-issued non-owner session.
- `node tests/support/run-auth-e2e.mjs --secure`: 8 passed, including the isolated owner login/logout, owner CSRF matrix, denied Keycloak intruder flow, and synthetic non-owner-token coverage. The unique Keycloak realm was removed; no database, OCR, or MinIO fixture was requested.

## Earlier verification (2026-11-30, Asia/Bangkok)

Run date: 2026-11-30 (Asia/Bangkok)

## Passed

- Refactor working tree, 2026-11-30: `npx playwright test tests/e2e/workbench.spec.ts` passed 6 desktop/mobile navigation and language tests, including new OCR/STT route URLs. `node tests/support/run-auth-e2e.mjs --chat --secure` passed 2 desktop journeys using the live Chat provider; `--chat-mock --secure --mobile` passed 2 mobile journeys against the mock. Both exercise image attachment, history, and deletion confirmation. `--worker --secure` and `--worker --secure --mobile` passed live OCR upload, result, editing, history and delete confirmation. `--stt --secure` and `--stt --secure --mobile` passed synthetic audio through the live STT worker, transcript review, export and delete confirmation. The helpers reported isolated schema, bucket, upstream job and realm cleanup. Browser network assertions check page requests stay on the app origin.
- Refactor static bundle check: 16 files under `.next-verify/static` did not contain the configured values of `AUTH_SECRET`, `AUTH_KEYCLOAK_SECRET`, `MINIO_SECRET_KEY`, `STT_DELETE_TOKEN`, `DATABASE_URL`, `OCR_API_URL`, `STT_API_URL` or `CHAT_API_URL`. This checks these configured values only; it is not a general secret scan.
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
- `node tests/support/run-auth-e2e.mjs --chat-mock --secure` (Chat attachment preview update): 2 passed; removed the dedicated link input, uploaded a synthetic PNG, served its preview through the owner-authenticated route, reopened history with the image still visible, rejected an anonymous image request (401), deleted the conversation and confirmed the image route returned 404, preserved chat context and simulated an upstream failure without a false answer. The isolated schema, bucket and Keycloak realm were removed.
- 2026-11-30 browser checks: `node tests/support/run-auth-e2e.mjs --worker --secure` passed live OCR history, editing, conflict, export, delete and sign-out; `--stt --secure` passed against the user-provided `C:\Users\Fluke\Downloads\video.mp4` (281.68-second MP4), including background completion, history reopen, transcript edit/conflict, video playback, TXT/SRT export and confirmed app/object/upstream deletion. `--chat --secure` passed both live Chat API browser journeys, including file upload, same-origin preview, history reopen, follow-up send and cleanup. `--chat-mock --secure` passed the deterministic persistence/failure journey. All generated schemas, buckets, test realms and upstream jobs were removed.
- The Chat, OCR and STT browser journeys record page network requests and assert all requests stay on the Next.js app origin; the live OCR, live STT MP4, live Chat, and Chat mock runs passed this assertion. Upstream traffic therefore originates from the server/worker paths, not the browser.
- `npm run test:unit`: 44 passed, 0 failed, 4 skipped.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed with one pre-existing `@next/next/no-img-element` warning in `src/features/workbench/ocr-review.tsx`; the new private Chat image preview adds no warning.
- `$env:NEXT_DIST_DIR='.next-verify-preview'; npm run build`: passed; the generated Next.js `tsconfig.json` include entries were reverted after the build.
- Applied `migrations/0201_chat_message_attachments.sql` transactionally to the configured `chat` schema after confirming `chat.messages` existed and the attachment table did not.
- Live browser check on `http://localhost:3100/workbench`: the Chat composer no longer shows a link field. The user-requested `915350596_30509128928687525_2964152376350006955_n.jpg` is displayed above its message in the reopened MOPH Meet conversation; the loaded image measured 1280×720 in the browser. Its bytes were restored to private MinIO and linked to the existing message from the user's local file without resending the image or question to the Chat API. The earlier live question returned the three Telemedicine roles described in the infographic.
- Live OCR capability at `http://192.168.1.112:8001/api/v1/ocr/capabilities`: reported JPEG, PNG and PDF support with a 20 MiB upload limit, matching the Chat upload allowlist.
- STT deletion probe against a random nonexistent ID: invalid bearer token returned 401; configured local token returned 404. No existing STT job was targeted.

All integration and E2E data was synthetic and scoped to a generated test schema, bucket, realm, or upstream job. The fixtures removed the resources they created.

## Failed or unavailable

- No pre-refactor screenshots were captured during this run. Desktop/mobile browser behavior was tested, but a screenshot-by-screenshot comparison against issue #10 was not completed. No deployment was performed.
- An earlier live Chat request returned HTTP 502; the current E2E's live chat requests succeeded on 2026-11-30. This is a point-in-time check, not an uptime guarantee. Provider data-retention terms have not been verified; do not use sensitive content in Chat until that is resolved.
- Chat conversation history persists in PostgreSQL and recent turns are sent as one flattened `message` to the existing API. In a live synthetic probe, asking for `CLOUD-7426` from an earlier turn returned `OK`; provider-side contextual recall is therefore not verified/reliable. The mock verifies history forwarding only, not model memory. Older attachments are not re-uploaded on follow-up turns.
- Chat attachments are now retained in private MinIO until conversation deletion; MinIO versioning may preserve noncurrent object versions. Attachments sent before this migration generally had no retained bytes and cannot display an image preview; the MOPH Meet image above is an exception restored from the user's local source. A later question still does not reprocess an earlier file automatically; attach it again when needed.
- Chat intentionally has no dedicated link field. URLs typed into a normal message are not fetched by Playground; live URL retrieval was not tested.
- Sign-out clears the local Auth.js session; it does not explicitly terminate the Keycloak SSO session.
- OCR partial-page failure was not exercised against the live OCR service. Unit tests cover partial-result handling.
- Restart recovery and expiry are verified with isolated PostgreSQL lease/recovery integration tests; a process-kill/restart against a live upstream job was not run.
- Authenticated mobile service journeys were not run. Mobile browser coverage is limited to module navigation, sidebar use, and language persistence.
- OCR/STT review editing and playback controls were tested in the desktop browser only; mobile-specific editor behavior remains unverified.
- History search/status filters and duplicate-upload detection remain unfinished.

## Runtime

The local ignored `.env.local` enables `AUTH_ENFORCE_OWNER=true` and `NEXT_PUBLIC_WORKBENCH_DURABLE=1`. Migration `0300_stt_edits.sql` was applied to the local `app` schema so transcript review works there. The Next.js app is available at `http://localhost:3100`; `/workbench` redirects to Keycloak when signed out. The Node worker is a separate background process and must be restarted after a machine restart (`npm run worker`).

The repository is private. The GitHub default branch is `master` (there is no `main` branch). No GitHub issue is considered fully complete solely because its build or partial E2E checks passed.
