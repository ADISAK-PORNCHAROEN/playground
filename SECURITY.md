# Security

No owner-approved vulnerability reporting contact or disclosure policy has been provided. The repository is private; choose a disclosure contact before making it public.

The application supports one configured Keycloak owner. Set `AUTH_ENFORCE_OWNER=true` to protect the workbench and demo routes; job and conversation routes enforce the owner at the server boundary. The default local demo mode is not an authenticated multi-user service. Keep `AUTH_SECRET`, Keycloak client credentials, the owner subject, database credentials, MinIO credentials and `STT_DELETE_TOKEN` in ignored `.env.local` or a secret store. Never put them in docs, commits, issue comments or logs.

OCR/STT originals and results are stored in the configured private MinIO bucket, with work state in PostgreSQL. Do not make the bucket public. STT cleanup uses a bearer token; only send that token over HTTPS or to a loopback/private-network endpoint. The local environment uses the configured private STT endpoint.

Persistent Chat accepts one PDF, PNG, or JPEG attachment per message, up to 20 MiB. The server bounds the multipart stream and checks the extension, MIME type when present, and file signature before forwarding it to the configured Chat API, which uses OCR for supported documents. The original attachment is retained in the configured private MinIO bucket and its display metadata is stored in PostgreSQL until the conversation is deleted. An owner-authenticated, private no-store route serves image previews; deleting a conversation attempts to remove its current objects, while MinIO versioning may retain noncurrent versions. URLs typed in a message are not fetched by Playground. Chat provider retention and deletion terms remain unverified; do not send sensitive content through Chat until they are understood.

The current diff received a bounded manual review and behavior tests; that is not a full repository audit, penetration test or security certification. Review code and dependency changes using `.agents/skills/security-review/SKILL.md`.

See [docs/SECURITY-REVIEW.md](docs/SECURITY-REVIEW.md) for the reviewed boundaries, selected OWASP controls, evidence and remaining gaps for this implementation.
