# Chat

## Sub-features
Send a message with a PNG, reopen history, and delete the test conversation.

## How to get to it (user POV)
Sign in and open AI Chat in the workbench.

## Driving it with Playwright
Run `node tests/support/run-auth-e2e.mjs --chat-mock --secure`. The test submits a synthetic image and messages, reopens the conversation and verifies attachment access and cleanup.

## Gotchas
The deterministic provider is a mock; use `--chat --secure` separately to test the real provider.
