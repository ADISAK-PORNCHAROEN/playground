import { expect, test } from "@playwright/test";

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
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("http://localhost:3199/");
  const session = await (await page.request.get("/api/auth/session")).json();
  expect(session).toBeNull();
  await page.goto("/workbench");
  await expect(page).toHaveURL(/\/api\/auth\/signin/);
});

test("another Keycloak user cannot access owner jobs", async ({ page }) => {
  test.skip(!process.env.TEST_INTRUDER_USERNAME || !process.env.TEST_OWNER_PASSWORD, "isolated Keycloak fixture required");
  await page.goto("/api/auth/signin");
  await page.getByRole("button", { name: /keycloak/i }).click();
  await page.locator("#username").fill(process.env.TEST_INTRUDER_USERNAME ?? "");
  await page.locator("#password").fill(process.env.TEST_OWNER_PASSWORD ?? "");
  await page.locator("#kc-login").click();
  await page.waitForURL(/\/api\/auth\/error/);
  expect((await page.request.get("/api/jobs?service=ocr")).status()).toBe(401);
  await page.goto("/workbench");
  await expect(page).toHaveURL(/\/api\/auth\/signin/);
});
