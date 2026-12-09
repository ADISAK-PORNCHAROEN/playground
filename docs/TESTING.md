# Testing

Run `npm run lint` and `npm run build` for the baseline checks. Run `npm run test:unit` for the available Node tests and `npm run test:e2e` for browser checks. Browser smoke checks alone do not verify the external services or durable job recovery.

Storage integration tests require local MinIO credentials and explicitly setting `TEST_MINIO_ALLOW_CREATE=1`; they create a randomly named test bucket and remove only that bucket and its test objects. Keycloak integration tests use `node tests/support/run-auth-e2e.mjs`, which creates and removes a randomly named test realm. Add `--jobs` to test the authenticated job API, `--worker --secure` for the live OCR browser/worker journey including owner access, `--stt --secure` for live turbo transcription and authenticated cleanup, or `--chat --secure` for live chat send/history/attachment journeys. Use `--chat-mock --secure` for deterministic chat persistence, context-forwarding and failure handling. These options create isolated schemas and buckets. A mock result is not evidence that the live provider passed. Credentials belong in `.env.local`, never in test output or committed files.

`--secure` also runs anonymous access checks for job, conversation, private file and demo API routes, plus same-origin mutation checks. State-changing API requests must provide a trusted `Origin` or same-origin `Referer`; requests with neither are rejected. The project-specific `AUTH_URL` is the trusted public origin behind a proxy.

The application shares one PostgreSQL database between separately owned schemas. Tests may use a dedicated test database or a uniquely named `playground_e2e_` schema in the configured database; they must not modify or clean up the application's schemas or user data. `TEST_DATABASE_URL` can point at a dedicated test database; when blank, tests use `DATABASE_URL` and isolate themselves in a random schema.

Persistent Chat requires `migrations/0200_chat_conversations.sql` followed by `migrations/0201_chat_message_attachments.sql` in the `chat` schema. The latter stores private attachment metadata and removes legacy filename markers from message text. The isolated Chat E2E applies both migrations only in its generated test schema and uses a generated MinIO bucket.

To run the repository integration test, set `TEST_DATABASE_ALLOW_SCHEMA_CREATE=1` for that command. The fixture creates a random `playground_e2e_` schema, applies the job migration there, and removes only that schema. If `TEST_DATABASE_URL` omits credentials, the fixture uses those from `DATABASE_URL`.

Set `TEST_OCR_ALLOW_LIVE=1` to run the live OCR integration check with the generated sample image. The check deletes the job it created. Live STT tests require the deployed STT service to expose authenticated job deletion and its `STT_DELETE_TOKEN` to match the service configuration; the E2E cleanup reads only upstream job IDs from its generated test schema and removes only those IDs before dropping the schema and bucket.

The OCR review E2E verifies page image access, edit persistence, stale revision rejection, TXT download and cleanup. The STT review E2E verifies authenticated audio access, transcript edit persistence, conflict rejection, TXT export and SRT export when timestamps are available. Apply `migrations/0300_stt_edits.sql` to the application `app` schema before using persistent STT transcript edits; the test fixture applies the migration only inside its isolated schema.

Record the tested revision, commands, results, skipped checks and remaining limitations. A successful build does not establish that the browser journeys, service failures or restart recovery work.
# STT review regression

Run `npm run test:stt-review` after installing the Playwright Chromium browser (`npx playwright install chromium`). This runs the real STT review component against delayed and failed synthetic save and reload responses; it does not require live provider credentials.
