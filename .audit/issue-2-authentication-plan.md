# Issue #2 authentication plan

## Done predicate

- The configured Keycloak owner can establish and clear the application session.
- An unauthenticated user and a different Keycloak subject cannot read the private workspace, job or conversation data, or private files.
- State-changing endpoints reject a foreign origin and reject requests with neither a trusted Origin nor Referer.
- The isolated Keycloak realm and any generated fixtures are removed after the run.
- `npm run lint`, `npx tsc --noEmit`, `npm run test:unit`, the focused E2E checks, and `npm run build` pass. The PR is pushed and ready for independent review, not merged.

The auth data shape is a server-validated `Owner` derived only from the Keycloak subject configured for the single-owner deployment. State-changing API requests also carry a trusted browser source origin, resolved from Origin or Referer and compared with the configured public origin.

## Workflow

1. Ground the issue against the branch, auth routes, API ownership checks, deployment configuration and existing tests.
2. Capture baseline lint and unit results; add a focused source-origin regression test and observe it fail before changing production code.
3. Implement source-origin validation, then expand isolated authorization coverage for private APIs and file routes.
4. Run isolated Keycloak owner, logout, intruder, and anonymous access journeys; confirm generated realm cleanup.
5. Run typecheck, focused and full checks, build, and a bounded security review against the resulting diff.
6. Commit, push, open a review-ready PR, monitor checks and review feedback, and leave merge and issue closure to the coordinator.

Rigor is high because the work protects sessions, private user data and writes. No deployment or production data mutation is in scope.
