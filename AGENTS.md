<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes â€” APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` â€” verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Playground Agent Guide

## Working agreements

Use npm and preserve existing changes. Keep product assumptions explicit. Project-local pstack preferences are in `.agents/pstack-models.md`; verify the host reads them before relying on them.

## Find the source

The App Router lives in `src/app`; package scripts are in `package.json`. See `docs/ARCHITECTURE.md` and `docs/TESTING.md`.

## Read by task

- Product: `PRODUCT.md`; domain: `CONTEXT.md`; UI: `DESIGN.md`.
- Behavior or tests: `.agents/skills/test-engineering/SKILL.md`.
- Code, dependency or executable configuration changes: `.agents/skills/security-review/SKILL.md`; policy: `SECURITY.md`.
- Codebase discovery: `.agents/skills/graphify/SKILL.md`.
- Requested hook changes: `.agents/skills/hook-management/SKILL.md`.
- UI design: `.agents/skills/impeccable/SKILL.md`. Its separate engine is not installed; do not download it without an explicit request.

## Completion

Review changes against relevant skills and run appropriate npm checks. Report gaps and observed results.
