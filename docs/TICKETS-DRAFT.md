# Ticket breakdown draft

1. **Authenticated private workspace** — Blocked by: none. Sign in through the project Keycloak realm and reach a protected workspace; unauthenticated access to data is denied.
2. **Persist and recover an OCR job** — Blocked by: 1. Upload to private storage, submit OCR, return later to see page results and recover pending status after restart.
3. **Persist and recover an STT job** — Blocked by: 1. Submit audio with turbo, return to see transcript and recover pending status after restart.
4. **Have a persistent conversation** — Blocked by: 1. Chat with prior messages and one optional PDF/image, retaining context only after verifying the existing service supports the chosen approach.
5. **Correct and export OCR results** — Blocked by: 2. Edit page text with original preserved and detect conflicting edits.
6. **Review and export STT results** — Blocked by: 3. Seek audio when timestamps allow, edit segments preserving originals, and export original or edited TXT/SRT.
7. **Manage history, retries and deletion** — Blocked by: 2, 3, 4. Search per-module work, detect duplicate uploads, retry failed work manually and permanently delete with upstream outcome reporting and late-result protection.
8. **Bilingual responsive portfolio and dashboard** — Blocked by: 1. View project information without login; owner sees service status and recent work; use Thai/English and mobile layouts.

Each issue will include observable acceptance criteria and native GitHub blocking links where available. These are prospective features, not claims that the demo already implements them.
