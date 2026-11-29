# Playground workspace — approved visual reference

Status: The owner accepted the current workspace design on 2026-11-29. These images are screenshots of the running local app in its empty state, not mock data or a claim that planned backend capabilities are complete. Preserve the overall structure and interaction style when extending the workspace.

## Screens

### Chat

![Chat workspace](chat.jpg)

- Shared left sidebar for choosing Chat, OCR and STT, starting a new item and opening recent history.
- Header identifies the current module. Empty state centers a short prompt.
- Composer is at the bottom of the main area, with optional attachment and send action; responses appear as user and assistant turns.
- Chat memory is not yet available: each request is independent. The interface must not imply otherwise until verified and implemented.

### Document OCR

![OCR workspace](ocr.jpg)

- Module heading explains the task. A file-selection panel accepts PDF/JPG/PNG and provides a clear primary action.
- A separate result area presents extracted text and copy/download actions when available. Task state and errors are visible in the work area.

### Speech to text

![STT workspace](stt.jpg)

- Same navigation and task/result structure as OCR, adapted to audio and the default turbo model.
- Keep upload, progress, results and recovery understandable without exposing backend details.

## Shared layout and visual language

- Restrained, app-like interface: pale neutral sidebar, white work area, thin borders, dark readable text and muted green for selection and primary actions.
- Use concise labels, consistent outlined icons, visible keyboard focus, and distinct empty, loading and error states. Do not show fabricated live service status.
- At narrower widths the sidebar opens from the header, and OCR/STT panels stack. The screenshot viewport is approximately 860 px wide; actual mobile behavior should be verified when implementation changes.
- Preserve real history and do not replace it with examples. Screenshots show empty history.

## Current implementation and limits

The workspace is currently a local demo guarded by temporary Basic authentication; Keycloak is not yet connected. PostgreSQL stores basic history, while original files are not yet stored by the app. OCR and STT status is checked manually and upstream jobs may expire. Chat backend context support is unverified. These limitations are separate from the accepted visual structure.

Implementation at capture time: `src/app/workbench/page.tsx` and `src/app/globals.css` in the local working tree. These files contain uncommitted changes and may not yet be present on the GitHub default branch. Update these references when the implementation changes.
