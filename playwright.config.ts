import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  fullyParallel: true,
  reporter: "list",
  use: {
    baseURL: "http://localhost:3199",
    httpCredentials: { username: "demo", password: "isolated-e2e-password" },
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "npx next dev --hostname 127.0.0.1 --port 3199",
    url: "http://localhost:3199",
    reuseExistingServer: false,
    timeout: 90_000,
    // A browser fixture must explicitly provide a connection scoped to its isolated schema.
    env: {
      NEXT_DIST_DIR: ".next-e2e",
      AUTH_URL: "http://localhost:3199",
      AUTH_SECRET: "isolated-e2e-auth-secret",
      AUTH_KEYCLOAK_ISSUER: process.env.AUTH_KEYCLOAK_ISSUER ?? "https://keycloak.example.invalid/realms/playground-e2e",
      AUTH_KEYCLOAK_ID: process.env.AUTH_KEYCLOAK_ID ?? "playwright-e2e",
      AUTH_KEYCLOAK_SECRET: process.env.AUTH_KEYCLOAK_SECRET ?? "isolated-e2e-client-secret",
      AUTH_KEYCLOAK_OWNER_SUBJECT: process.env.AUTH_KEYCLOAK_OWNER_SUBJECT ?? "isolated-e2e-owner",
      AUTH_ENFORCE_OWNER: process.env.AUTH_ENFORCE_OWNER ?? "false",
      NEXT_PUBLIC_WORKBENCH_DURABLE: process.env.NEXT_PUBLIC_WORKBENCH_DURABLE ?? "0",
      DEMO_PASSWORD: "isolated-e2e-password",
      DATABASE_URL: process.env.E2E_ISOLATED_DATABASE_URL ?? "postgresql://test:test@127.0.0.1:1/isolated",
    },
  },
});
