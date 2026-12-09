import { expect, test } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.use({ httpCredentials: undefined, trace: "off", screenshot: "off", video: "off" });

test("isolated Keycloak owner can sign in and obtain a session", async ({ page }) => {
  test.skip(!process.env.TEST_OWNER_USERNAME || !process.env.TEST_OWNER_PASSWORD, "isolated Keycloak fixture required");
  await page.goto("/api/auth/signin");
  await page.getByRole("button", { name: /keycloak/i }).click();
  await page.locator("#username").fill(process.env.TEST_OWNER_USERNAME ?? "");
  await page.locator("#password").fill(process.env.TEST_OWNER_PASSWORD ?? "");
  await page.locator("#kc-login").click();
  await page.waitForURL("http://localhost:3199/**");
  const response = await page.request.get("/api/auth/session");
  expect(response.status()).toBe(200);
  const session: unknown = await response.json();
  expect(session && typeof session === "object" && "user" in session).toBeTruthy();
});

test("owner can sign out and the session is cleared", async ({ page }) => {
  test.setTimeout(90_000);
  test.skip(!process.env.TEST_OWNER_USERNAME || !process.env.TEST_OWNER_PASSWORD, "isolated Keycloak fixture required");
  await page.goto("/api/auth/signin");
  await page.getByRole("button", { name: /keycloak/i }).click();
  await page.locator("#username").fill(process.env.TEST_OWNER_USERNAME ?? "");
  await page.locator("#password").fill(process.env.TEST_OWNER_PASSWORD ?? "");
  await page.locator("#kc-login").click();
  await page.waitForURL("http://localhost:3199/**");
  await page.goto("/workbench");
  await page.addStyleTag({ content: "nextjs-portal { pointer-events: none !important; }" });
  const openSidebar = page.getByRole("button", { name: "Open sidebar" });
  if (await openSidebar.isVisible()) await openSidebar.click();
  await page.getByRole("button", { name: "Sign out" }).click({ timeout: 10_000 });
  await page.waitForURL("http://localhost:3199/", { timeout: 15_000 });
  const session = await (await page.request.get("/api/auth/session")).json();
  expect(session).toBeNull();
  await page.goto("/workbench");
  await expect(page).toHaveURL(/\/api\/auth\/signin/);
});

test("authenticated owner rejects mutations without a trusted source", async ({ page }) => {
  test.setTimeout(90_000);
  test.skip(!process.env.TEST_OWNER_USERNAME || !process.env.TEST_OWNER_PASSWORD || !process.env.AUTH_KEYCLOAK_OWNER_SUBJECT, "isolated Keycloak fixture required");
  await page.goto("/api/auth/signin");
  await page.getByRole("button", { name: /keycloak/i }).click();
  await page.locator("#username").fill(process.env.TEST_OWNER_USERNAME ?? "");
  await page.locator("#password").fill(process.env.TEST_OWNER_PASSWORD ?? "");
  await page.locator("#kc-login").click();
  await page.waitForURL("http://localhost:3199/**");

  const sessionResponse = await page.request.get("/api/auth/session");
  expect(sessionResponse.status()).toBe(200);
  const session = await sessionResponse.json() as { user?: { id?: unknown } } | null;
  expect(session?.user?.id).toBe(process.env.AUTH_KEYCLOAK_OWNER_SUBJECT);
  const ownerControl = await page.request.get("/api/jobs?service=invalid");
  expect(ownerControl.status()).toBe(400);

  const jobId = "b219dc48-0529-4939-8dbe-a0dc89e566e0";
  const conversationId = "3bba00a2-0a36-4317-a4ca-93bdbd380c1e";
  const mutations = [
    { method: "POST", path: "/api/jobs" },
    { method: "DELETE", path: `/api/jobs/${jobId}` },
    { method: "POST", path: `/api/jobs/${jobId}/retry` },
    { method: "PUT", path: `/api/jobs/${jobId}/ocr` },
    { method: "PUT", path: `/api/jobs/${jobId}/transcript` },
    { method: "POST", path: "/api/conversations" },
    { method: "DELETE", path: `/api/conversations/${conversationId}` },
    { method: "POST", path: `/api/conversations/${conversationId}/messages` },
    { method: "POST", path: "/api/demo" },
    { method: "POST", path: "/api/demo/history" },
  ] as const;
  const untrustedSources = [
    { label: "missing source", headers: {} },
    { label: "foreign Origin", headers: { Origin: "https://evil.example" } },
    { label: "foreign Referer", headers: { Referer: "https://evil.example/attack" } },
    {
      label: "foreign Origin with trusted Referer",
      headers: { Origin: "https://evil.example", Referer: "http://localhost:3199/workbench" },
    },
  ] as const;

  for (const mutation of mutations) {
    for (const source of untrustedSources) {
      const response = await page.request.fetch(mutation.path, {
        method: mutation.method,
        headers: source.headers,
      });
      expect(response.status(), `${mutation.method} ${mutation.path} with ${source.label}`).toBe(403);
    }
  }
});

test("another Keycloak user cannot access protected pages, APIs, or files", async ({ page }) => {
  test.skip(!process.env.TEST_INTRUDER_USERNAME || !process.env.TEST_OWNER_PASSWORD, "isolated Keycloak fixture required");
  await page.goto("/api/auth/signin");
  await page.getByRole("button", { name: /keycloak/i }).click();
  await page.locator("#username").fill(process.env.TEST_INTRUDER_USERNAME ?? "");
  await page.locator("#password").fill(process.env.TEST_OWNER_PASSWORD ?? "");
  await page.locator("#kc-login").click();
  await page.waitForURL(/\/api\/auth\/error/);

  const sessionResponse = await page.request.get("/api/auth/session");
  expect(sessionResponse.status()).toBe(200);
  expect(await sessionResponse.json()).toBeNull();

  for (const pathname of ["/workbench", "/workbench/chat", "/workbench/ocr", "/workbench/stt"]) {
    await page.goto(pathname);
    await expect(page).toHaveURL(/\/api\/auth\/signin/);
  }

  const jobId = "b219dc48-0529-4939-8dbe-a0dc89e566e0";
  const conversationId = "3bba00a2-0a36-4317-a4ca-93bdbd380c1e";
  const messageId = "ed5e4a8d-ca64-49bb-9c77-42bdb9910ee0";
  const apiReads = [
    "/api/jobs?service=ocr",
    `/api/jobs/${jobId}`,
    "/api/conversations",
    `/api/conversations/${conversationId}`,
    "/api/demo/history",
    `/api/jobs/${jobId}/ocr`,
    `/api/jobs/${jobId}/transcript`,
  ];
  for (const path of apiReads) {
    const response = await page.request.get(path);
    expect(response.status(), path).toBe(401);
  }

  const privateFiles = [
    `/api/jobs/${jobId}/ocr/1`,
    `/api/jobs/${jobId}/audio`,
    `/api/conversations/${conversationId}/messages/${messageId}/attachment`,
  ];
  for (const path of privateFiles) {
    const response = await page.request.get(path);
    expect(response.status(), path).toBe(401);
  }
});

test("a valid Auth.js token for a non-owner cannot access protected pages, APIs, or files", async ({ page }) => {
  test.skip(process.env.AUTH_ENFORCE_OWNER !== "true", "owner enforcement is required");

  const cookieName = "authjs.session-token";
  const token = await encode({
    token: {
      sub: "isolated-e2e-non-owner",
      name: "Synthetic Non-owner",
      email: "non-owner@example.invalid",
    },
    secret: "isolated-e2e-auth-secret",
    salt: cookieName,
    maxAge: 8 * 60 * 60,
  });

  const attachNonOwnerToken = async () => {
    await page.context().addCookies([{
      name: cookieName,
      value: token,
      url: "http://localhost:3199",
      httpOnly: true,
      sameSite: "Lax",
    }]);
  };

  await attachNonOwnerToken();
  expect((await page.context().cookies("http://localhost:3199"))
    .some((cookie) => cookie.name === cookieName && cookie.value === token)).toBeTruthy();
  const sessionResponse = await page.request.get("/api/auth/session");
  expect(sessionResponse.status()).toBe(200);
  expect(await sessionResponse.json()).toBeNull();
  expect(sessionResponse.headers()["set-cookie"] ?? "").toContain(`${cookieName}=`);

  for (const pathname of ["/workbench", "/workbench/chat", "/workbench/ocr", "/workbench/stt"]) {
    await attachNonOwnerToken();
    await page.goto(pathname);
    await expect(page).toHaveURL(/\/api\/auth\/signin/);
  }

  const jobId = "b219dc48-0529-4939-8dbe-a0dc89e566e0";
  const conversationId = "3bba00a2-0a36-4317-a4ca-93bdbd380c1e";
  const messageId = "ed5e4a8d-ca64-49bb-9c77-42bdb9910ee0";
  const protectedReads = [
    "/api/jobs?service=ocr",
    `/api/jobs/${jobId}`,
    "/api/conversations",
    `/api/conversations/${conversationId}`,
    "/api/demo/history",
    `/api/jobs/${jobId}/ocr`,
    `/api/jobs/${jobId}/transcript`,
    `/api/jobs/${jobId}/ocr/1`,
    `/api/jobs/${jobId}/audio`,
    `/api/conversations/${conversationId}/messages/${messageId}/attachment`,
  ];
  for (const path of protectedReads) {
    await attachNonOwnerToken();
    const response = await page.request.get(path);
    expect(response.status(), path).toBe(401);
  }
});
