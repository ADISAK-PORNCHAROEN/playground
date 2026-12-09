import nextEnv from "@next/env";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createJobsFixtures } from "./jobs-fixtures.mjs";
const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

async function main() {
  const configuredIssuer = new URL(process.env.AUTH_KEYCLOAK_ISSUER || "https://keycloak.archonnode.com/realms/playground");
  const realmPath = configuredIssuer.pathname.replace(/\/+$/, "");
  const discoveryUrl = new URL(`${realmPath}/.well-known/openid-configuration`, configuredIssuer.origin);
  const discovery = await fetch(discoveryUrl, { signal: AbortSignal.timeout(5000) });
  if (!discovery.ok) throw new Error(`Test realm discovery failed (${discovery.status})`);
  const metadata = await discovery.json();
  const canonicalIssuer = new URL(metadata.issuer);
  const trustedIssuerRoot = "https://keycloak.archonnode.com";
  if (canonicalIssuer.origin !== trustedIssuerRoot || canonicalIssuer.pathname.replace(/\/+$/, "") !== realmPath) {
    throw new Error("Test Keycloak issuer must resolve to the trusted HTTPS host and configured realm");
  }
  const issuerRoot = trustedIssuerRoot;
  const root = issuerRoot;
  const body = new URLSearchParams({ grant_type: "password", client_id: "admin-cli", username: process.env.SETUP_KEYCLOAK_ADMIN_USERNAME || "", password: process.env.SETUP_KEYCLOAK_ADMIN_PASSWORD || "" });
  const login = await fetch(`${root}/realms/master/protocol/openid-connect/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body });
  if (!login.ok) throw new Error(`Test realm admin authentication failed (${login.status})`);
  let { access_token: token } = await login.json();
  const realm = `playground-e2e-${randomUUID().slice(0, 12)}`;
  const password = randomBytes(24).toString("base64url");
  let created = false;
  let jobsFixtures;
  let worker;
  let chatStub;
  let chatStubPort;
  async function admin(path, method = "GET", payload) {
    const request = () => fetch(`${root}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(payload ? { "content-type": "application/json" } : {}) }, body: payload ? JSON.stringify(payload) : undefined });
    let response = await request();
    if (response.status === 401) {
      const refreshed = await fetch(`${root}/realms/master/protocol/openid-connect/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body });
      if (!refreshed.ok) throw new Error(`Test realm admin authentication failed (${refreshed.status})`);
      ({ access_token: token } = await refreshed.json());
      response = await request();
    }
    if (!response.ok) throw new Error(`Test realm ${method} failed (${response.status})`);
    return response;
  }
  try {
    await admin("/admin/realms", "POST", { realm, enabled: true, registrationAllowed: false }); created = true;
    await admin(`/admin/realms/${realm}/clients`, "POST", { clientId: "e2e-web", enabled: true, protocol: "openid-connect", publicClient: false, standardFlowEnabled: true, implicitFlowEnabled: false, directAccessGrantsEnabled: false, serviceAccountsEnabled: false, redirectUris: ["http://localhost:3199/api/auth/callback/keycloak"], webOrigins: ["http://localhost:3199"], attributes: { "pkce.code.challenge.method": "S256" } });
    const clients = await (await admin(`/admin/realms/${realm}/clients?clientId=e2e-web`)).json();
    if (clients.length !== 1) throw new Error("Test client was not created uniquely");
    const secret = await (await admin(`/admin/realms/${realm}/clients/${clients[0].id}/client-secret`)).json();
    await admin(`/admin/realms/${realm}/users`, "POST", { username: "test-owner", enabled: true, firstName: "Test", lastName: "Owner", email: "test-owner@example.invalid", emailVerified: true, credentials: [{ type: "password", value: password, temporary: false }] });
    await admin(`/admin/realms/${realm}/users`, "POST", { username: "test-intruder", enabled: true, firstName: "Test", lastName: "Intruder", email: "test-intruder@example.invalid", emailVerified: true, credentials: [{ type: "password", value: password, temporary: false }] });
    const users = await (await admin(`/admin/realms/${realm}/users?username=test-owner&exact=true`)).json();
    if (users.length !== 1) throw new Error("Test owner was not created uniquely");
    const withWorker = process.argv.includes("--worker");
    const withSecure = process.argv.includes("--secure");
    const withStt = process.argv.includes("--stt");
    const withChatStub = process.argv.includes("--chat-mock");
    const project = process.argv.includes("--mobile") ? "mobile" : "desktop";
    const withChat = process.argv.includes("--chat") || withChatStub;
    const withJobs = process.argv.includes("--jobs") || withWorker || withChat || withStt;
    if (withJobs) jobsFixtures = await createJobsFixtures();
    const playwrightArgs = [];
    const workers = process.argv.find((argument) => /^--workers=\d+$/.test(argument));
    if (workers) playwrightArgs.push(workers);
    const grepIndex = process.argv.indexOf("--grep");
    if (grepIndex >= 0 && process.argv[grepIndex + 1]) playwrightArgs.push("--grep", process.argv[grepIndex + 1]);
    if (withChatStub) {
      chatStub = spawn(process.execPath, ["tests/support/chat-test-server.mjs"], { stdio: ["ignore", "ignore", "inherit", "ipc"] });
      chatStubPort = await new Promise((resolve, reject) => { chatStub.once("message", resolve); chatStub.once("error", reject); chatStub.once("exit", () => reject(new Error("Chat fixture stopped unexpectedly"))); });
    }
    if (withWorker || withStt) {
      worker = spawn(process.execPath, ["--import", "tsx", "src/worker/main.ts"], { stdio: "inherit", env: { ...process.env, ...jobsFixtures.env, DATABASE_URL: jobsFixtures.env.E2E_ISOLATED_DATABASE_URL, JOB_DB_SCHEMA: jobsFixtures.env.E2E_JOB_SCHEMA, WORKER_POLL_INTERVAL_MS: "1000", WORKER_IDLE_INTERVAL_MS: "200" } });
    }
    const authTests = withSecure
      ? ["tests/e2e/keycloak.spec.ts", "tests/e2e/jobs-access.spec.ts"]
      : withJobs || (!withStt && !withWorker && !withChat)
        ? ["tests/e2e/keycloak.spec.ts"]
        : [];
    const featureTest = withStt
      ? "tests/e2e/stt-flow.spec.ts"
      : withWorker
        ? "tests/e2e/worker-flow.spec.ts"
        : withChat
          ? "tests/e2e/chat-flow.spec.ts"
          : withJobs
            ? "tests/e2e/jobs-flow.spec.ts"
            : undefined;
    const testFiles = [...authTests, ...(featureTest ? [featureTest] : [])];
    const child = spawn(process.execPath, ["node_modules/@playwright/test/cli.js", "test", ...testFiles, ...playwrightArgs, `--project=${project}`], { stdio: "inherit", env: { ...process.env, ...jobsFixtures?.env, ...(withChatStub ? { CHAT_API_URL: `http://127.0.0.1:${chatStubPort}`, TEST_CHAT_MOCK: "1" } : {}), AUTH_ENFORCE_OWNER: withSecure ? "true" : "false", NEXT_PUBLIC_WORKBENCH_DURABLE: withWorker || withChat || withStt || withSecure ? "1" : "0", AUTH_KEYCLOAK_ISSUER: `${issuerRoot}/realms/${realm}`, AUTH_KEYCLOAK_ID: "e2e-web", AUTH_KEYCLOAK_SECRET: secret.value, AUTH_KEYCLOAK_OWNER_SUBJECT: users[0].id, TEST_OWNER_USERNAME: "test-owner", TEST_OWNER_PASSWORD: password, TEST_INTRUDER_USERNAME: "test-intruder" } });
    const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("exit", resolve); });
    if (code !== 0) throw new Error(`Browser test failed (${code})`);
  } finally {
    if (chatStub && chatStub.exitCode === null) chatStub.kill();
    let workerStopped = true;
    if (worker && worker.exitCode === null) {
      worker.kill();
      await new Promise((resolve) => { worker.once("exit", resolve); setTimeout(resolve, 5000).unref(); });
      workerStopped = worker.exitCode !== null || worker.signalCode !== null;
    }
    try { if (jobsFixtures && workerStopped) { await jobsFixtures.cleanup(); console.log("Isolated test schema and bucket removed."); } else if (!workerStopped) throw new Error("Test worker did not stop; fixtures retained for safety"); }
    finally { if (created) { await admin(`/admin/realms/${realm}`, "DELETE"); console.log("Isolated test realm removed."); } }
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
