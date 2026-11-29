# AI Services Playground — blueprint

Status: design draft for owner review, 2026-11-29. No claim that features are implemented. Source of decisions: PRODUCT.md and design conversation.

## Goal and boundaries

A personal portfolio website with separate Chat, OCR and STT modules. Public landing page within the private network; owner-only application via existing Keycloak. Responsive Thai/English UI, remembered language. The three modules work independently. Cross-module handoff is deferred.

## Experience

- Landing: introduce the project and modules without exposing operational status.
- Authenticated dashboard: service readiness and recent work; separate module histories support name search and status filters.
- Chat: text-only or one PDF/image per conversation; persisted history and follow-up questions using prior context and attachment. Test existing backend first: its contract accepts a message and optional file, but does not specify conversation memory or guarantee file processing. Show failures and avoid claiming memory until verified.
- OCR: submit one PDF/JPG/PNG; track pages; compare page image with extracted text; edit page text preserving original; show partial failures; retry full file as a new job, retaining previous results until success.
- STT: submit audio with turbo as default, observe progress, listen and seek from timed segments when supported, edit transcript while retaining original; export original or edited TXT/SRT. Model selection beyond turbo remains open.
- Duplicate files: detect content match and offer the previous work or a new job. Multiple jobs allowed; downstream services control processing capacity.
- Offline or failure: retain file, show error and allow manual retry. Continue processing when the browser closes; after restart reconcile outstanding jobs. If an upstream job expired, offer to start again from retained file.
- Delete: confirm permanent deletion of app-owned data. Attempt upstream cancellation/deletion if supported and separately report its outcome. A deleted job must not be restored by a late result.

## System flow

Browser → Next.js server and authenticated endpoints → PostgreSQL for users, conversations, job state and metadata; MinIO for originals and artifacts; separate OCR, STT and chatbot adapters. A durable background process reconciles OCR/STT job status and persists results before upstream expiry, independent of the browser. Exact runtime, deployment and implementation approach are open. Authentication must protect every data and file route server-side.

Store upstream IDs, normalized and upstream statuses, timestamps and failure details. Keep original and edited outputs distinct; use revision checks to detect simultaneous edits. Store files privately and use scoped access; no credentials in browser or source control. Keycloak user identity must be validated server-side and tied to owned records. Original files and results remain until deleted by the owner.

## API observations (OpenAPI inspected 2026-11-29)

- OCR: POST `/api/v1/ocr/jobs` (multipart; 202); GET job and pages; per-page image; DELETE job; capabilities; expiry and partial completion. Exact cancellation semantics not verified.
- STT: POST `/jobs` (multipart; 202; turbo or large-v3); GET job and result (`json`, `txt`, `srt`, `original-json`); PUT transcript segments; health. Cancellation/deletion, retention, timestamps and original preservation are not confirmed by contract.
- Chat: POST `/api/v1/chat` accepts message and optional file, returns answer. File descriptions mention limitations. Conversation memory and multi-turn behavior are not documented.

## Implementation order

1. Confirm login and private storage, configure project-specific Keycloak realm and dedicated MinIO access. PostgreSQL database `playground` and limited application role already exist.
2. Establish schema, auth and private file ownership, durable job processing and restart recovery.
3. Build OCR and STT flows using their real contracts; preserve original and edited results and implement deletion and conflict handling.
4. Test chat with PDFs/images and multi-turn context; implement only behavior that can be verified.
5. Add responsive bilingual landing, dashboard and histories; verify representative end-to-end journeys, failure paths and restart recovery.

## Acceptance scenarios

- An unauthenticated visitor can view the landing page but cannot access protected pages, APIs or files.
- The owner signs in, uploads a file, leaves the page, returns and sees the same job and persisted result after a restart.
- OCR partial completion is visible; a full-file retry does not erase prior results prematurely; page edits do not erase OCR originals.
- STT segments can be edited without losing originals; exports reflect the selected version, and seeking works when timestamps exist.
- Chat follow-up refers correctly to prior messages and its one attached file; otherwise show the limitation instead of implying memory.
- A duplicate is detected and can be reopened or processed anew; stale edits are rejected or require explicit overwrite.
- Deletion removes app-owned records and objects, reports upstream outcome, and late worker results cannot resurrect the job.
- Thai/English selection persists; principal flows work on mobile and desktop.

## Open verification and decisions

- Keycloak admin login is pending; realm, client, account and integration are not configured.
- MinIO endpoint supplied, but console/API distinction, bucket, policy, connectivity and credentials are unverified.
- Confirm whether chatbot sends private data to an external provider, supports PDFs/images and conversation context, and what it retains.
- Confirm STT file limits, timestamps, transcript export semantics, original retention and deletion; confirm OCR limits, TTL, cancellation and retry behavior through controlled tests.
- Resolve database migrations, worker deployment, object deletion/retry guarantees, backups, upload limits and access/session configuration before production use.
