import { expect, test } from "@playwright/test";
import { watchSameOriginRequests } from "../support/browser-network";
import { openWorkbenchSidebar, selectWorkbenchService } from "../support/workbench-ui";

test.use({ trace: "off", screenshot: "off", video: "off" });
test.setTimeout(180_000);

const trustedOrigin = "http://localhost:3199";

test("OCR finishes after leaving its page and reopens from history", async ({ page }) => {
  test.skip(!process.env.TEST_OWNER_USERNAME || !process.env.TEST_OWNER_PASSWORD || !process.env.E2E_JOB_SCHEMA, "isolated worker fixtures required");
  if (process.env.AUTH_ENFORCE_OWNER === "true") {
    await page.goto("/workbench");
    await expect(page).toHaveURL(/\/api\/auth\/signin/);
    const forbidden = await page.request.post("/api/demo", { headers: { Origin: trustedOrigin }, multipart: { service: "chat", action: "submit", message: "synthetic" } });
    expect(forbidden.status()).toBe(401);
  }
  await page.goto("/api/auth/signin");
  await page.getByRole("button", { name: /keycloak/i }).click();
  await page.locator("#username").fill(process.env.TEST_OWNER_USERNAME ?? "");
  await page.locator("#password").fill(process.env.TEST_OWNER_PASSWORD ?? "");
  await page.locator("#kc-login").click();
  await page.waitForURL("http://localhost:3199/**");
  await page.goto("/workbench");
  const assertSameOriginRequests = watchSameOriginRequests(page);
  await selectWorkbenchService(page, "Document OCR");
  await page.locator("#file").setInputFiles("tests/fixtures/ocr-sample.png");
  const accepted = page.waitForResponse((response) => response.url().endsWith("/api/jobs") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Extract text" }).click();
  const created = await accepted;
  expect(created.status()).toBe(202);
  const id: string = (await created.json()).work.id;
  await selectWorkbenchService(page, "AI Chat");
  await expect.poll(async () => {
    const response = await page.request.get(`/api/jobs/${id}`);
    return response.status() === 200 ? (await response.json()).work.status : "unavailable";
  }, { timeout: 70000, intervals: [1000, 2000] }).toMatch(/^(completed|partially-completed)$/);
  await page.reload();
  await selectWorkbenchService(page, "Document OCR");
  await openWorkbenchSidebar(page);
  await page.getByRole("button", { name: /ocr-sample\.png/i }).click();
  await expect(page.getByText(/completed/i).first()).toBeVisible();
  const detail = await page.request.get(`/api/jobs/${id}`);
  const data = await detail.json();
  expect(data.work.result.pages.length).toBeGreaterThan(0);
  const review = page.getByRole("region", { name: "Review OCR results" });
  const pageImage = review.getByRole("img").first();
  await expect.poll(() => pageImage.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(pageImage).toBeVisible();
  const original = await (await page.request.get(`/api/jobs/${id}/ocr`)).json();
  const first = original.pages.find((item: { status: string }) => item.status === "completed");
  expect(first).toBeTruthy();
  const textarea = review.getByRole("textbox").first();
  await textarea.fill("Synthetic corrected OCR text");
  await review.getByRole("button", { name: "Save page" }).first().click();
  await expect(review.getByText("Saved.")).toBeVisible();
  const stale = await page.request.put(`/api/jobs/${id}/ocr`, { headers: { Origin: trustedOrigin }, data: { attemptId: original.attemptId, pageNumber: first.pageNumber, revision: 0, text: "stale edit" } });
  expect(stale.status()).toBe(409);
  const updated = await (await page.request.get(`/api/jobs/${id}/ocr`)).json();
  expect(updated.pages[0].edit.text).toBe("Synthetic corrected OCR text");
  expect(updated.pages[0].originalText).toBe(first.originalText);
  await page.reload();
  await selectWorkbenchService(page, "Document OCR");
  await openWorkbenchSidebar(page);
  await page.getByRole("button", { name: /ocr-sample\.png/i }).click();
  await expect(page.getByRole("textbox", { name: "Edited text" }).first()).toHaveValue("Synthetic corrected OCR text");
  const txtExport = page.getByRole("link", { name: "Download TXT" });
  if ((page.viewportSize()?.width ?? 1024) > 760) {
    const ocrDownload = page.waitForEvent("download");
    await txtExport.click();
    expect((await ocrDownload).suggestedFilename()).toBe("ocr-result.txt");
  } else {
    await expect(txtExport).toHaveAttribute("download", "ocr-result.txt");
  }
  await page.getByRole("button", { name: "Delete task" }).click();
  const confirmation = page.getByRole("dialog", { name: "Delete task" });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("region", { name: "Review OCR results" })).toBeVisible();
  await page.getByRole("button", { name: "Delete task" }).click();
  const deleted = page.waitForResponse((response) => response.url().endsWith(`/api/jobs/${id}`) && response.request().method() === "DELETE");
  await page.getByRole("dialog").getByRole("button", { name: "Delete task" }).click();
  expect((await deleted).status()).toBe(202);
  if (process.env.AUTH_ENFORCE_OWNER === "true") {
    await page.addStyleTag({ content: "nextjs-portal { pointer-events: none !important; }" });
    await openWorkbenchSidebar(page);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL("http://localhost:3199/");
    expect((await page.request.get("/api/jobs?service=ocr")).status()).toBe(401);
  }
  assertSameOriginRequests();
});
