# Design

## Current direction

A restrained, task-focused application workspace inspired by familiar chat and developer tools. A left sidebar separates Chat, OCR and STT and shows recent items for the selected module. A simple content area prioritizes the current task, status and output. On mobile the sidebar opens from the header.

The public landing remains a project introduction. Use neutral surfaces, green for selection and primary actions, consistent outlined icons, visible focus and clear loading, empty and error states. Do not imply that chat memory, persistent files or background processing are implemented.

## Evidence

The workspace and styles are implemented in `src/app/workbench/page.tsx` and `src/app/globals.css`. The owner accepted this workspace direction on 2026-11-29. See [the screen reference](docs/design/WORKSPACE.md) for captures and layout details; acceptance of the visual direction does not mean the full product is implemented.
