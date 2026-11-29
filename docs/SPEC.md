# Spec: AI Services Playground

## Problem Statement

The owner needs a personal portfolio that demonstrates chat, OCR and speech-to-text together, without confusing separate services or exposing internal data. An interview demo is needed first; the complete experience needs durable history, authentication and reliable job management.

## Solution

Provide a responsive website with a public introduction and three separately usable modules, followed by a private owner workspace. Build a minimal local demonstration first, then implement the persistent, secure experience. Do not claim unverified upstream capabilities.

## User Stories

1. As a visitor, I want to understand each service, so that I can evaluate the project.
2. As the owner, I want to open each module independently, so that I can demonstrate individual capabilities.
3. As the owner, I want to ask a question with or without one PDF or image, so that I can use chat with relevant material.
4. As the owner, I want a chat to retain its prior conversation and attachment context, so that follow-up questions make sense.
5. As the owner, I want to upload a PDF or image, so that OCR extracts its text.
6. As the owner, I want to see OCR progress and per-page results, so that partial failures are visible.
7. As the owner, I want to edit OCR text per page while keeping original output, so that I can correct recognition errors.
8. As the owner, I want to transcribe audio using turbo, so that I can review speech as text.
9. As the owner, I want to play audio and seek to a transcript segment when timestamps support it, so that I can verify content.
10. As the owner, I want to edit segments and export original or edited TXT/SRT, so that I can use the result and preserve provenance.
11. As the owner, I want multiple jobs to continue while I leave the page, so that I can work on other tasks.
12. As the owner, I want interrupted work reconciled after restart, so that I can recover results when upstream still has them.
13. As the owner, I want to see errors and retry manually, so that I control repeated processing.
14. As the owner, I want a warning for duplicate content, so that I can reuse existing work or explicitly create new work.
15. As the owner, I want a history per module with name search and status filtering, so that I can find my work.
16. As the owner, I want original files and results retained until I delete them, so that I can return later.
17. As the owner, I want to delete work after confirmation and see upstream deletion outcomes, so that I understand what was actually removed.
18. As the owner, I want stale edits detected, so that another open tab cannot silently overwrite my work.
19. As the owner, I want Keycloak login and private file access, so that internal information is restricted.
20. As a visitor or owner, I want mobile-friendly Thai and English interfaces with a remembered language choice, so that I can use the site comfortably.
21. As the owner, I want a dashboard with service status and recent work, so that I can see what needs attention.

## Implementation Decisions

- A single Next.js application with feature-oriented Chat, OCR, and STT modules and an independently supervised Node worker. Feature operations own lifecycle and are called by both web and worker; avoid a separate backend or Redis at this scale.
- Candidate libraries: Auth.js/Keycloak, pg and Drizzle migrations, pg-boss, S3 SDK for MinIO, Zod, next-intl, Vitest and Playwright; verify versions and integrations before installation.
- Workers capture results before expiry, handle ambiguous submission without blindly resending, use fenced leases and cannot restore deleted work. Object cleanup is tracked separately until physical deletion is confirmed.
- Three independent modules; cross-module handoff is deferred. The landing page does not expose live service status. The portfolio and services run locally or on a private network.
- Use the existing Keycloak with a project realm and one owner account. PostgreSQL stores application records; existing MinIO stores private original files and artifacts. Exact Keycloak and MinIO setup is pending.
- OCR and STT are asynchronous upstream jobs. Keep upstream IDs and statuses, persist results before expiry, reconcile on restart, and distinguish partial OCR from success. Retry whole OCR files without discarding old results prematurely.
- Store original and edited outputs separately; check revisions on writes. Retain until explicitly deleted. Record the outcome of upstream deletion or cancellation and prevent late results from restoring deleted work.
- The demo is local-only and currently uses a temporary password gate; it is not production authentication, and no persistence or Keycloak/MinIO integration is claimed.
- OCR accepts PDF/JPG/PNG; STT uses turbo by default. Chat supports one PDF/image per conversation in the intended product, subject to actual backend verification. Existing API has no documented memory/session field.
- Service endpoints are server configured, not arbitrary user-supplied URLs. Private data must not be sent to an unknown provider before its destination and retention are verified.

## Testing Decisions

- Test observable behavior at the highest practical seam: browser through authenticated server endpoints to services, with synthetic files and isolated data; exercise real available integrations where safe. Confirm unauthorized access, invalid input, service failure, partial completion, deletion and restart recovery.
- Test concurrency conflict, persistence and access boundaries using isolated database and storage resources. Confirm chat follow-ups and file support against the real backend before claiming them. Use narrow checks for cases impractical to drive end to end.
- The scaffold has lint/build but no established automated application test suite. Existing local demo smoke tests are manual and should inform, not substitute for, repeatable behavioral checks.

## Out of Scope

Cross-module handoff in the first version, public self-registration, multiple users in the initial release, and unsupported claims of upstream cancellation, chat context or file deletion. Advanced persistent features are not part of the interview demo.

## Further Notes

Chat health returned 200 but a real request returned upstream HTTP 429. OCR and STT synthetic jobs completed. Keycloak login and MinIO setup remain pending. Demo uses HTTP Basic on loopback only, with no production security claims.
