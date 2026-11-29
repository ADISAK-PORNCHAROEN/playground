# Bounded security review

Review date: 2026-11-29 (Asia/Bangkok)
Target: `codex/playground-persistent-workflows` working tree before its story commits
Method: manual changed-boundary review plus the listed integration/E2E checks and `npm audit --omit=dev`. This is not a full repository audit or penetration test.

## Scope and boundaries

- Identity: Keycloak OIDC PKCE/state/nonce, configured owner subject, Auth.js session and protected workbench/API handlers (`src/server/auth`, `src/proxy.ts`, `src/app/api`). The owner and unauthorized-user E2Es passed; unauthenticated job APIs returned 401.
- Uploads and job data: bounded request parsing, service/type/size checks, UUID-based object keys, owner-scoped PostgreSQL operations, leases/fences and deletion tombstones (`src/app/api/jobs`, `src/server/jobs`, migrations). OCR/STT real-service E2Es and isolated repository/storage tests passed.
- Review endpoints: OCR page images and edits and STT audio/transcript routes resolve work through the authenticated owner, reject cross-origin mutations, validate IDs and edit revisions, and return private no-store media. Original OCR text and STT segments remain available separately from edits. Browser E2Es covered page edits/conflicts/download, audio access, transcript conflicts, exports and cleanup.
- Upstream and object storage: fixed server-side origins, redirect rejection, timeouts and bounded response bodies; private MinIO configuration and STT delete-token transport checks (`src/server/integrations`, `src/server/storage`, `src/worker`). No browser-controlled upstream URL is accepted.
- Chat: owner-scoped conversation queries, parameterized SQL, bounded message input and upstream response, visible 429/502 failures. The real Chat provider returned 502; mock E2E passed. Do not send sensitive content until the provider failure and retention terms are resolved.
- Dependencies and secrets: production `npm audit` reported 0 vulnerabilities. `.env.local` is ignored; the changed-file scan found no configured local credential values in the 96 reviewed paths. No secret was included in logs, commits or issue updates.

## Selected control mapping

The mappings below are bounded to this diff. A checked control is not a statement of general OWASP compliance.

| Source | Application and evidence | Outcome |
| --- | --- | --- |
| [OWASP Top 10:2025](https://top10.owasp.org/2025/0x00_2025-Introduction/): A01, A02, A03, A04, A05, A06, A07, A08, A09, A10 | Access boundaries, configuration, dependency lock/audit, OIDC and internal transport, parameterized queries, durable workflow, login denial, provider/result handling, secret-safe error paths and failure handling were reviewed in the changed files. | Bounded review only; no full category-by-category assessment. |
| [ASVS 5.0.0 V2.2.1–V2.2.2](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/docs_en/OWASP_Application_Security_Verification_Standard_5.0.0_en.flat.json) | Service-layer allowlists and bounds for job/chat inputs; E2E and unit coverage. | Partially verified; see upload content gap below. |
| ASVS 5.0.0 V2.3.1 and V2.3.3 | Owner-scoped operations and transactional conversation/job state; PostgreSQL repository integration tests. | Verified for exercised flows. |
| ASVS 5.0.0 V5.2.1 and V5.2.2 | Request/file size limits and content checks on OCR input. | V5.2.1 checked for configured limits. V5.2.2 is incomplete for STT: the API checks the filename extension but does not validate audio magic bytes/content. |
| ASVS 5.0.0 V5.3.2 | Server-generated UUID object keys; client filenames are sanitized and used only as display names. | Manually verified in upload path. |
| [WSTG-v42-ATHZ-02](https://wstg.owasp.org/v4.2/4-Web_Application_Security_Testing/05-Authorization_Testing/02-Testing_for_Bypassing_Authorization_Schema/) | Isolated owner and intruder identities; anonymous job API request checks. | Exercised for workbench and job API paths. Other API surfaces were reviewed in code, not all independently driven through the browser. |
| [WSTG-v42-SESS-06](https://wstg.owasp.org/v4.2/4-Web_Application_Security_Testing/06-Session_Management_Testing/06-Testing_for_Logout_Functionality/) | Logout clears the Auth.js session cookie; the browser test confirms `/workbench` redirects afterward. | Partial. Keycloak SSO logout and replay of a captured prior session cookie were not tested; do not claim global SSO termination or server-side token revocation. |

## Remaining security work

- Validate STT audio content signatures in addition to the filename extension, or narrow supported formats to those that can be validated safely.
- If logout must end Keycloak SSO, add and test the provider end-session flow. Assess whether the selected stateless JWT session design needs server-side revocation for the deployment threat model.
- Add per-owner request/storage quotas or rate limiting before exposing the service beyond a single trusted owner.
- Run a dedicated security test against every protected API/file path and production deployment configuration before making the repository or service public.
