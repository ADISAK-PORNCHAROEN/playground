# Local demo

Run `npm install` then `npm run dev`. Open http://127.0.0.1:3100. This demo is local-only: do not expose this HTTP Basic authentication setup to a network or the internet. It is a temporary gate, not Keycloak, TLS, or production access control.

The workspace uses username `demo` and the locally generated `DEMO_PASSWORD` in `.env.local`, which is ignored by Git. Set OCR_API_URL, STT_API_URL and CHAT_API_URL in `.env.local` if the default addresses differ.

This demo stores recent task titles, chat prompts, upstream job IDs, status, and viewed text results in PostgreSQL `app.demo_history`. Original files are not stored by the application. This is not the final per-module history schema. The demo has no background reconciliation, document context memory, editing, Keycloak or MinIO integration. Keep the page open while checking jobs. OCR jobs expire upstream; STT deletion is not documented. The chatbot health endpoint returned healthy but an actual request returned upstream HTTP 429. Only use non-sensitive test content until the chatbot provider and retention are understood.

To provision the demo history table on a fresh database, apply `migrations/0001_demo_history.sql` and then `migrations/0002_demo_history_prompt.sql` using a migration-aware database role. The current private database has this migration applied.
