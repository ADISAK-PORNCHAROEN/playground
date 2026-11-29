# Architecture: AI Services Playground

Status: **proposed target**, 2026-11-29. This document distinguishes the running demo from the intended system. The structure and libraries below have not yet been installed or implemented. Product requirements remain in [PRODUCT.md](../PRODUCT.md); see [project blueprint](PROJECT-BLUEPRINT.md) for scope.

## Current implementation

The Next.js application serves the landing page and a single workbench. The durable path uses a Keycloak-backed, single-owner session; OCR/STT jobs and edits live in PostgreSQL, their originals and artifacts live in a private MinIO bucket, and `src/worker/main.ts` processes jobs independently of the browser. Chat conversations use the PostgreSQL `chat` schema and keep optional PDF/PNG/JPEG attachments in private MinIO until the conversation is deleted. Chat sends the recent message text and the current attachment to its configured upstream API; it does not re-send older files automatically. A local demo fallback remains in `src/app/api/demo/route.ts`. See `src/app/workbench/page.tsx`, `src/app/api/jobs/route.ts`, `src/app/api/conversations/route.ts`, `src/worker/main.ts` and [DEMO.md](DEMO.md).

## Target system

```mermaid
flowchart LR
    B[Browser: landing and workspace] --> N[Next.js: pages and protected API]
    N --> K[Keycloak: OIDC]
    N --> A[Feature modules: chat / OCR / STT]
    W[Separate supervised worker] --> A
    A --> P[(PostgreSQL: owned records and durable jobs)]
    A --> M[(MinIO: private originals and artifacts)]
    A --> O[OCR API]
    A --> S[STT API]
    A --> C[Chat API]
```

Use one repository and one Next.js application with a separate Node.js worker process, both calling the same server-side feature modules. The worker is independently supervised and must run without an open browser or request. The service modules, not route handlers or the worker, own decisions and state transitions. No separate backend server or Redis is necessary for the initial single-owner installation.

### Boundaries and ownership

- `app`: routing, rendering, request validation and response conversion. Protected operations verify the server session and ownership at the data/feature boundary; `proxy.ts` may improve navigation but is never the only authorization check.
- `features/ocr`, `features/stt`, `features/chat`: each owns its actions, domain types, state, validation and UI. The API shapes and failures of OCR, STT and Chat are not forced into one generic optional-field object.
- `server/integrations`: one adapter per upstream. Adapters validate untrusted responses, hide upstream URLs/status fields, timeouts and limits, and return normalized domain results. Callers never receive provider credentials.
- `server/db`, `server/storage`, `server/auth`: PostgreSQL transactions/migrations, private MinIO objects and Keycloak-backed sessions respectively. Database records and storage keys are server-only.
- `worker`: schedules and reconciles durable work by calling the same feature operations; it does not independently own business state.
- `components/ui`, `i18n`: genuinely shared presentation and translations only. Keep feature-only components in their feature.

## Proposed folder structure

This is a target map, **not a claim that these paths exist**. Create folders as their first feature is implemented; don't add empty placeholder files or duplicate APIs.

```text
src/
  app/                          # Next routes, layouts, handlers
    (public)/                   # landing
    (private)/                  # dashboard and module pages
    api/                        # thin authenticated, validated HTTP handlers
  features/
    ocr/                        # actions, types, OCR-specific UI and tests
    stt/                        # actions, types, STT-specific UI and tests
    chat/                       # conversations, context policy and UI
  server/
    auth/                       # Keycloak/OIDC session and owner checks
    db/                         # connection, schema and transaction support
    storage/                    # private MinIO object operations
    integrations/               # ocr, stt and chat HTTP adapters
    jobs/                       # worker scheduling, leases, recovery
  components/ui/                # shared accessible UI primitives
  i18n/                         # Thai/English configuration and messages
  worker/                       # process entry point and graceful shutdown
migrations/                     # reviewed, versioned SQL migration history
tests/                          # cross-feature integration and browser journeys
docs/                           # architecture, operations and product decisions
```

A public feature entry point should expose complete operations, not database rows, `Request`, `FormData`, provider JSON or internal queue stages. Use import boundaries/lint rules once feature modules exist. Begin with folders inside the existing package; introduce npm workspaces only if independently built packages become necessary.

## Caller usage and type sketch

Conceptual signatures only: these are **not implemented exports**. Handlers authenticate first; the authenticated owner is constructed on the server, never accepted from request JSON.

```ts
const owner = await requireOwner();
const submitted = await ocr.submit({ owner, upload, requestKey });
const detail = await ocr.get({ owner, workId: submitted.workId });
await ocr.editPage({ owner, workId: detail.id, page: 1, expectedRevision, text });

await worker.run({ signal }); // separate supervised process

type AttemptState =
  | { kind: "queued" }
  | { kind: "submitting" }
  | { kind: "submission-unknown" }
  | { kind: "running"; upstreamId: string; expiresAt: Date | null }
  | { kind: "capturing" }
  | { kind: "completed" }
  | { kind: "partially-completed" }
  | { kind: "failed"; reason: string };

type EditResult<T> =
  | { kind: "saved"; value: T; revision: number }
  | { kind: "conflict"; current: T; revision: number };
```

The feature API hides storage, upstream HTTP, transaction boundaries and job orchestration. Return application IDs to the browser, not raw provider IDs. Define lifecycle variants and ID validation when implementing; avoid generic stages or adapters exposed to UI callers.

## Data and lifecycle invariants

- PostgreSQL is authoritative for owner, work, attempts, status, revisions and recovery. MinIO owns bytes. A work item can have multiple attempts; original OCR pages and STT results remain separate from owner edits. Latest is derived, not kept in a competing mutable copy. Chat owns conversations, messages and at most one optional attachment.
- Store original bytes durably before dispatch; record upload intent, stream/hash to a private unique object key, then finalize the work/attempt and enqueue in one PostgreSQL transaction where supported. Reconcile orphaned objects after crashes. Duplicate detection is scoped to owner and content hash; it warns rather than silently reusing files.
- OCR currently reports a one-hour TTL, but read its capabilities and actual expiry rather than hard-code that observation. Save completed page results and images before expiry; preserve partial results. A supervised worker reconciles active jobs after restart.
- A timed-out upstream submission may already have created a job. Unless idempotency or job lookup is proven, mark `submission-unknown`; never blindly resubmit. An explicit retry starts a new attempt and keeps old results. Poll/capture retries are distinct from new submission.
- A worker claims bounded work with a lease and generation/fencing token; conditional publication prevents stale workers from overwriting current state. Original capture and user edits have separate ownership; concurrent edits use revision checks.
- Delete first revokes reads and fences publication in a database transaction. Independently retry MinIO cleanup and any supported upstream deletion/cancellation. Report application cleanup and upstream cleanup separately; do not claim physical deletion until in-flight writes have drained and objects/versions are confirmed removed. Account for object lock, versioning and backups. Preserve only minimal cleanup metadata until finished.
- Chat history storage is separate from actual contextual inference. The upstream endpoint documents a single message and optional file; prove history and attachment handling before promising context. Verify provider destination and retention before using sensitive input.

## Libraries proposed (not installed)

| Purpose | Recommendation | Why / constraint |
| --- | --- | --- |
| Web | Existing Next.js App Router, React, TypeScript, Tailwind | Keep current stack; no second framework needed. |
| Authentication | Auth.js (`next-auth`) with Keycloak OIDC | Evaluate the compatible release first; Auth.js currently documents Next.js v5 as beta. Keycloak realm/client, redirects, session and allowlisted owner need real integration testing. |
| DB | `pg` + `drizzle-orm`; `drizzle-kit` for migrations | PostgreSQL already exists; checked-in SQL migrations and transactions make state changes reviewable. |
| Durable jobs | `pg-boss` | PostgreSQL-backed scheduling avoids adding Redis. Run worker separately; validate migrations/privileges, retries, queue retention and idempotency with the actual DB. A small PostgreSQL lease loop is an alternative if queue needs stay narrow. |
| Storage | `@aws-sdk/client-s3` | Server-side S3-compatible API for MinIO; verify endpoint, addressing, permissions and deletion/version behavior against the actual deployment. MinIO SDK is a viable alternative; choose one. |
| Boundary validation | `zod` | Parse inputs, environment and provider payloads at boundaries. |
| Localization | `next-intl` | Thai/English in App Router; verify compatibility with installed Next version. |
| Testing | `vitest`, `@playwright/test` | Unit/integration checks plus browser flows; use isolated database, bucket and synthetic fixtures. |

Use Node's built-in `fetch` until an actual client need warrants another package. Install libraries as each vertical slice uses them, pin compatible releases, and run audit/build/tests; do not install a whole speculative stack for the interview demo.

## Architectural rationale

**Problem:** Durable private OCR/STT processing, stateful chat and deletion span services with different contracts. The demo's one generic route cannot own these lifecycles, and HTTP request or browser lifetime cannot guarantee result capture.

**Synthesis:** Prefer a feature-oriented modular monolith with a separate worker over a workspace of separately built server/core packages. Both keep one owner for state and a supervised worker; the chosen shape removes package/build overhead for one application. Adopt the competing package design's deep feature interfaces, immutable attempt-scoped outputs, fenced leases, explicit ambiguous-submission state, and honest multi-stage deletion. Enforce imports locally; graduate to packages only when a second application or independent deployment actually needs them.

**Accepted tradeoffs:** One extra process must be deployed and monitored; PostgreSQL takes queue load; MinIO and DB operations require reconciliation rather than a fictional cross-system transaction. Auth.js release compatibility and chat memory remain implementation-time checks. A separate backend/microservices would introduce another network and operational boundary without a demonstrated need.

## Delivery and validation

1. Preserve the local demo. Verify Keycloak access and MinIO endpoint, privileges and storage policy; check upstream contracts and isolate test resources.
2. Implement one thin vertical slice: owner sign-in → store OCR original → queue attempt → worker captures pages → owner reads result. Test restart and authorization before expanding.
3. Add STT, chat, editing, export, search, deletion, i18n and dashboard in independently verifiable slices. Replace the demo Basic gate only when the Keycloak-protected path is tested; do not leave two active ways to perform the same protected action.
4. Test unauthorized access, request limits, timeout/ambiguous submission, partial results, TTL expiry, restart recovery, duplicate requests, stale edits, storage failure, delete/late-result races and browser flows. Never use real internal files as fixtures without authorization.

References: [Next.js authentication and DAL](https://nextjs.org/docs/app/guides/authentication), [Next.js backend-for-frontend](https://nextjs.org/docs/app/guides/backend-for-frontend), [Auth.js](https://authjs.dev/getting-started), [Drizzle PostgreSQL](https://orm.drizzle.team/docs/get-started/postgresql-new), [pg-boss](https://github.com/timgit/pg-boss), [S3 SDK](https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/s3/), [Zod](https://zod.dev/basics), [next-intl](https://next-intl.dev/docs/getting-started), [Playwright](https://playwright.dev/docs/intro).
