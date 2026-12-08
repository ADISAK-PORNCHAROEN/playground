# Bounded security review

## 2026-12-09 follow-up for issue #2 and auth section of #17

Target: changes from baseline `f40743ca1ad5fea3dd7b0ba70c48569d83772d50` in `src/server/origin.ts`, `tests/auth/origin.test.ts`, `tests/e2e/jobs-access.spec.ts`, `tests/e2e/keycloak.spec.ts`, `tests/support/run-auth-e2e.mjs`, `playwright.config.ts`, `.env.example`, `.env.production.example`, `docs/TESTING.md`, `docs/SERVER-DEPLOYMENT.md`, `docs/TEST-RESULTS.md`, `docs/SECURITY-REVIEW.md`, `.audit/issue-2-authentication-plan.md`, and `.audit/issue-2-authentication.tsv`. The PR #20 review follow-up adds authenticated-owner source checks, non-owner checks across protected pages, APIs and files, and dated sections for current and historical results.

Method: bounded manual review of mutation call sites and owner checks, focused unit and browser checks, plus production dependency audit. A prior reviewer manually inspected the original 14 changed files and found no confirmed security issue. The Codex Security scan did not complete because its launcher rejected this worktree. The approved Keycloak fixture was read directly from the STT worktree without copying or printing secrets; owner login/logout, authenticated-owner CSRF rejection, intruder denial and realm cleanup were exercised in an isolated realm.

| Source | Application and evidence | Outcome |
| --- | --- | --- |
| [OWASP Top 10:2025 A01](https://top10.org/2025/0x00_2025-Introduction/) | Keycloak subject allowlist, owner-scoped API access and protected file routes. A rejected non-owner session was followed by redirects from four workbench pages and 401s from protected APIs and files. | Verified for tested routes and identities. |
| [ASVS 5.0.0 V3.5.1](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x12-V3-Web-Frontend-Security.md) | Mutations compare Origin, or Referer when Origin is absent, to the configured public origin. Unit tests and an authenticated owner session reject missing, foreign Origin, foreign Referer, and contradictory Origin/Referer headers on all ten mutation routes. A valid owner session reached a control API result of 400 before any database call. | Verified for the covered server-side route checks. |
| [WSTG v4.2 SESS-05](https://github.com/OWASP/wstg/blob/master/v42/4-Web_Application_Security_Testing/06-Session_Management_Testing/05-Testing_for_Cross_Site_Request_Forgery.md) | The owner-authenticated Playwright request context sent 40 missing-source, foreign-Origin, foreign-Referer, and contradictory Origin/Referer requests to all ten mutation routes; each returned 403. This checks the server boundary with a live session cookie, not browser cross-site cookie policy. | Verified for the covered server-side route checks. |
| [WSTG v4.2 ATHZ-02](https://github.com/OWASP/wstg/blob/master/v42/4-Web_Application_Security_Testing/05-Authorization_Testing/02-Testing_for_Bypassing_Authorization_Schema.md) | The intruder could not obtain a session, and was redirected from four protected pages. Reads of seven protected API routes and three private-file routes returned 401. | Verified for tested routes and identities. |

Mutation handlers reject untrusted source headers before parsing payloads, writing data, or calling upstream services. The demo routes check owner enforcement before the source origin. Protected reads check the owner before querying data or streaming files. No confirmed authorization bypass was found in this bounded diff review. The isolated owner/non-owner login flow passed; this review is not a full penetration test.

## Earlier review (2026-11-30, Asia/Bangkok)

Review date: 2026-11-30 (Asia/Bangkok)
Target: current working tree plus uncommitted Chat attachment persistence/preview and existing OCR/STT changes
Method: bounded manual changed-boundary review plus the listed checks. The Codex Security diff scan was attempted but its host could not resolve this Windows worktree; `git rev-parse` confirmed a non-bare worktree and HEAD locally. No full-repository audit or penetration test was performed.

## Scope and boundaries

- Identity: Keycloak OIDC PKCE/state/nonce, configured owner subject, Auth.js session and protected workbench/API handlers (`src/server/auth`, `src/proxy.ts`, `src/app/api`). The owner and unauthorized-user E2Es passed; unauthenticated job APIs returned 401.
- Uploads and job data: bounded request parsing, service/type/size checks, UUID-based object keys, owner-scoped PostgreSQL operations, leases/fences and deletion tombstones (`src/app/api/jobs`, `src/server/jobs`, migrations). OCR/STT real-service E2Es and isolated repository/storage tests passed.
- Review endpoints: OCR page images and edits and STT audio/transcript routes resolve work through the authenticated owner, reject cross-origin mutations, validate IDs and edit revisions, and return private no-store media. Original OCR text and STT segments remain available separately from edits. Browser E2Es covered page edits/conflicts/download, audio access, transcript conflicts, exports and cleanup.
- Upstream and object storage: fixed server-side origins, redirect rejection, timeouts and bounded response bodies; private MinIO configuration and STT delete-token transport checks (`src/server/integrations`, `src/server/storage`, `src/worker`). No browser-controlled upstream URL is accepted.
- Chat: owner-scoped conversation queries and attachment retrieval, parameterized SQL, bounded multipart stream and upstream response, visible 429/502 failures, and one PDF/PNG/JPEG attachment up to 20 MiB. The upload allowlist checks extension, MIME type when supplied, and file signature. The original file is forwarded to the configured Chat API/OCR service and retained in the private MinIO bucket; only sanitized metadata and the object key are stored in PostgreSQL. Image retrieval is owner-authenticated, size-bounded, and `no-store`; conversation deletion attempts to remove the current objects. MinIO versioning may retain older object versions. Playground does not fetch URLs typed into normal messages. Provider retention remains unverified, so sensitive content is still out of scope.
- Dependencies and secrets: production `npm audit` reported 0 vulnerabilities. `.env.local` is ignored; the staged diff was checked before commit and contained neither that file nor populated secret assignments. No secret was included in logs or commits.

## Selected control mapping

The mappings below are bounded to this diff. A checked control is not a statement of general OWASP compliance.

| Source | Application and evidence | Outcome |
| --- | --- | --- |
| [OWASP Top 10:2025](https://top10.owasp.org/2025/0x00_2025-Introduction/): A01, A02, A05, A06, A08, A10 | Owner checks and same-origin mutation control; fixed upstream origin; escaped message/filename display and parameterized SQL; documented file type and size policy; content signatures; upstream failure mapping. A03, A04, A07 and A09 are excluded from this Chat patch because it changes no dependencies, cryptography, authentication design or security logging. | Bounded changed-scope manual review; no full category assessment. |
| [ASVS 5.0.0 V2.2.1–V2.2.2](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/docs_en/OWASP_Application_Security_Verification_Standard_5.0.0_en.flat.json) | Service-layer allowlists and bounds for job/chat inputs; E2E and unit coverage. | Partially verified; see upload content gap below. |
| ASVS 5.0.0 V2.3.1 and V2.3.3 | Owner-scoped operations and transactional conversation/job state; PostgreSQL repository integration tests. | Verified for exercised flows. |
| [ASVS 5.0.0 V5.2.1 and V5.2.2](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x14-V5-File-Handling.md) | Chat and OCR uploads are limited to 20 MiB; chat accepts PDF/PNG/JPEG only and checks extension, MIME type when supplied, and signatures. Unit tests cover valid JPEG, spoofed PDF, unsupported text, empty and oversized files; live browser test covered a real JPEG. | Chat path verified for those cases. Existing STT upload validation remains incomplete: it checks the filename extension but does not validate audio magic bytes/content. |
| ASVS 5.0.0 V5.3.2 | Server-generated UUID object keys; client filenames are sanitized and used only as display names. | Manually verified in upload path. |
| [WSTG-v42-ATHZ-02](https://wstg.owasp.org/v4.2/4-Web_Application_Security_Testing/05-Authorization_Testing/02-Testing_for_Bypassing_Authorization_Schema/) | Isolated owner and intruder identities; anonymous job API request checks. | Exercised for workbench and job API paths. Other API surfaces were reviewed in code, not all independently driven through the browser. |
| [WSTG-v42-SESS-06](https://wstg.owasp.org/v4.2/4-Web_Application_Security_Testing/06-Session_Management_Testing/06-Testing_for_Logout_Functionality/) | Logout clears the Auth.js session cookie; the browser test confirms `/workbench` redirects afterward. | Partial. Keycloak SSO logout and replay of a captured prior session cookie were not tested; do not claim global SSO termination or server-side token revocation. |
| [WSTG-v42-BUSL-08](https://wstg.owasp.org/v4.2/4-Web_Application_Security_Testing/10-Business_Logic_Testing/08-Test_Upload_of_Unexpected_File_Types/) | Chat accepts only allowlisted extensions/MIME types with matching file signatures; unit tests reject spoofed and unsupported files, and an authenticated browser flow forwarded a valid JPEG. | Partial: negative cases were checked at the policy helper, not driven through an authenticated HTTP endpoint; malware scanning and adversarial parser testing were not performed. |

## Remaining security work

- Validate STT audio content signatures in addition to the filename extension, or narrow supported formats to those that can be validated safely.
- If logout must end Keycloak SSO, add and test the provider end-session flow. Assess whether the selected stateless JWT session design needs server-side revocation for the deployment threat model.
- Add per-owner request/storage quotas or rate limiting before exposing the service beyond a single trusted owner.
- Run a dedicated security test against every protected API/file path and production deployment configuration before making the repository or service public.
- Verify the Chat provider's file retention and deletion behavior; upstream handling is outside this repository's control.
- Confirm the MinIO bucket's versioning and lifecycle policy. Application deletion removes current objects, but versioned storage may retain previous versions beyond conversation deletion.
