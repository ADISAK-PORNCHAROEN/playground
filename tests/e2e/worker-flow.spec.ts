import { expect, test } from "@playwright/test";

test.use({ trace: "off", screenshot: "off", video: "off" });
test.setTimeout(180_000);

test("OCR finishes after leaving its page and reopens from history", async ({ page }) => {
  test.skip(!process.env.TEST_OWNER_USERNAME || !process.env.TEST_OWNER_PASSWORD || !process.env.E2E_JOB_SCHEMA, "isolated worker fixtures required");
  if (process.env.AUTH_ENFORCE_OWNER === "true") {
    await page.goto("/workbench");
    await expect(page).toHaveURL(/\/api\/auth\/signin/);
    const forbidden = await page.request.post("/api/demo", { multipart: { service: "chat", action: "submit", message: "synthetic" } });
    expect(forbidden.status()).toBe(401);
  }
  await page.goto("/api/auth/signin");
  await page.getByRole("button", { name: /keycloak/i }).click();
  await page.locator("#username").fill(process.env.TEST_OWNER_USERNAME ?? "");
  await page.locator("#password").fill(process.env.TEST_OWNER_PASSWORD ?? "");
  await page.locator("#kc-login").click();
  await page.waitForURL("http://localhost:3199/**");
  await page.goto("/workbench");
  await page.getByRole("button", { name: "Document OCR" }).click();
  await page.locator("#file").setInputFiles("tests/fixtures/ocr-sample.png");
  const accepted = page.waitForResponse((response) => response.url().endsWith("/api/jobs") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Extract text" }).click();
  const created = await accepted;
  expect(created.status()).toBe(202);
  const id: string = (await created.json()).work.id;
  await page.getByRole("button", { name: "AI Chat" }).click();
  await expect.poll(async () => {
    const response = await page.request.get(`/api/jobs/${id}`);
    return response.status() === 200 ? (await response.json()).work.status : "unavailable";
  }, { timeout: 70000, intervals: [1000, 2000] }).toMatch(/^(completed|partially-completed)$/);
  await page.reload();
  await page.getByRole("button", { name: "Document OCR" }).click();
  await page.getByRole("button", { name: /ocr-sample\.png/i }).click();
  await expect(page.getByText(/completed/i).first()).toBeVisible();
  const detail = await page.request.get(`/api/jobs/${id}`);
  const data = await detail.json();
  expect(data.work.result.pages.length).toBeGreaterThan(0);
  expect((await page.request.delete(`/api/jobs/${id}`)).status()).toBe(202);
  if (process.env.AUTH_ENFORCE_OWNER === "true") {
    await page.addStyleTag({ content: "nextjs-portal { pointer-events: none !important; }" });
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL("http://localhost:3199/");
    expect((await page.request.get("/api/jobs?service=ocr")).status()).toBe(401);
  }
});
