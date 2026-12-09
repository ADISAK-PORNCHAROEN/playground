# Chat provider contract and data handling

Verified 2026-12-09 for issue #5. This is a source and terms review, not a live provider test.

## Playground behavior

- Persistent conversations and messages are stored in the PostgreSQL `chat` schema and scoped to the authenticated owner. Private attachment bytes are stored in the configured MinIO bucket. Attachment reads are owner checked and marked `no-store`; deleting a conversation removes its current application objects, subject to MinIO versioning behavior described in [SECURITY.md](../SECURITY.md).
- `src/server/chat-api.ts` sends up to 40 previous messages, flattened into the configured API's single `message` field, together with the current user message. The existing API does not expose a provider conversation ID. This forwards text history but cannot guarantee the model will use earlier turns.
- A file is sent only with the turn that attaches it. Later turns contain a `[Document attached]` marker in the flattened history, not the earlier file bytes or extracted OCR text. Playground now limits a persistent conversation to one retained attachment and tells the owner to start another conversation for a different file.
- Failed or malformed provider responses are not persisted as assistant answers. The route reports provider failures as an error response; the isolated browser flow verifies a mock 429 leaves the stored conversation unchanged.

## Inspected provider source

The configured default is `http://127.0.0.1:5000`, overrideable with `CHAT_API_URL`. No listener was available at that address during this review. The read-only sibling checkout `AI_CHATBOT_OCR_API` was at `c6144c12c784c91dc413100bbc264395ea0ccaae`; its source and tests were inspected without reading or changing its environment files or working tree.

At that revision, the endpoint used by Playground, `POST /api/v1/chat`, accepts a single multipart message and an optional PDF, PNG, or JPEG file. Its request does not contain a conversation ID or owner identifier. The successful upload path saves the file under the service's local `uploads/` directory, sends it to OCR, and inserts extracted text into the shared `chat.documents` table without an owner column. The inspected API has no conversation-history parameter or deletion/retention contract for those copies. An alternate `/api/v1/chat/completions` endpoint accepts structured text messages but no file; Playground does not call it.

The backend source defaults to `gemma-4-26b-a4b-it`, with a deployment environment override. The active deployed model and billing tier were not discoverable from the authorized local configuration. No request was sent to the provider during this issue because the service was unavailable and its storage/retention behavior is not owner isolated.

Google's current [Gemini API terms](https://aistudio.google.com/docs/terms), effective March 23, 2026, distinguish unpaid and paid use. For unpaid Gemini API quota, Google says submitted prompts, files and responses may be used to improve and develop products, human reviewers may inspect them, and sensitive, confidential or personal information must not be submitted. Paid Gemini API use requires a project with an active billing account; the terms say paid prompts and responses are not used to improve products but are logged for a limited period for safety, security and legal requirements, without giving an exact duration. The [pricing page](https://aistudio.google.com/docs/pricing) also distinguishes Free and Paid tiers. This app cannot confirm which tier the provider deployment uses, so the applicable retention policy is unknown.

## Required backend work for stronger guarantees

The separate `AI_CHATBOT_OCR_API` project needs an authenticated, owner-scoped conversation/file contract, including explicit file reuse behavior and deletion/retention for uploaded originals and extracted documents. Deployment ownership also needs to verify the active Google billing tier and its applicable retention terms. This repository does not change that project; until those dependencies are resolved, the UI states the limits and directs owners to use synthetic or non-sensitive content only.
