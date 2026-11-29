# Speech to text

## Sub-features
Submit synthetic audio, reopen the transcript, edit and export it.

## How to get to it (user POV)
Sign in and choose Speech to text.

## Driving it with Playwright
Run `node tests/support/run-auth-e2e.mjs --stt --secure`. Verify completed transcript, revision conflict, media, exports and deletion.

## Gotchas
Requires the live STT service and an authorized cleanup token. Only use an external video fixture if its owner explicitly permits it.
