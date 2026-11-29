# Security

No owner-approved vulnerability reporting contact or disclosure policy has been provided. The repository is private; choose a disclosure contact before making it public.

The application supports one configured Keycloak owner. Set `AUTH_ENFORCE_OWNER=true` to protect the workbench and demo routes; job and conversation routes enforce the owner at the server boundary. The default local demo mode is not an authenticated multi-user service. Keep `AUTH_SECRET`, Keycloak client credentials, the owner subject, database credentials, MinIO credentials and `STT_DELETE_TOKEN` in ignored `.env.local` or a secret store. Never put them in docs, commits, issue comments or logs.

OCR/STT originals and results are stored in the configured private MinIO bucket, with work state in PostgreSQL. Do not make the bucket public. STT cleanup uses a bearer token; only send that token over HTTPS or to a loopback/private-network endpoint. The local environment uses the configured private STT endpoint.

Persistent Chat currently supports text conversations only; file attachments are unavailable. A live Chat request returned HTTP 502 during verification, and the provider's data-retention terms remain unverified. Do not send sensitive content through Chat until both are resolved.

The current diff received a bounded manual review and behavior tests; that is not a full repository audit, penetration test or security certification. Review code and dependency changes using `.agents/skills/security-review/SKILL.md`.

See [docs/SECURITY-REVIEW.md](docs/SECURITY-REVIEW.md) for the reviewed boundaries, selected OWASP controls, evidence and remaining gaps for this implementation.
