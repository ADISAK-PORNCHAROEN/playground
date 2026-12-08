import { expect, test, type Page } from "@playwright/test";

type MockWork = {
  id: string;
  service: "ocr";
  title: string;
  status: string;
  result: unknown;
  createdAt: string;
  updatedAt: string;
};

const originalWork: MockWork = {
  id: "24a1cbbf-53f8-4a3c-92e0-0fd2ce0711db",
  service: "ocr",
  title: "Invoice January.png",
  status: "queued",
  result: { pages: [{ page_number: 1, status: "completed", original_text: "Kept from the previous attempt" }] },
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:01:00.000Z",
};

function work(id: string, title: string, status: string, result: unknown = null): MockWork {
  return { ...originalWork, id, title, status, result };
}

async function openSidebar(page: Page, isMobile: boolean) {
  if (isMobile) await page.getByRole("button", { name: "Open sidebar" }).click();
}

async function mockHistory(page: Page, ocrItems: MockWork[] = [originalWork], sttItems: unknown[] = []) {
  await page.route("**/api/conversations*", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/jobs*", async (route) => {
    if (route.request().method() === "GET") {
      const service = new URL(route.request().url()).searchParams.get("service");
      return route.fulfill({ json: { items: service === "ocr" ? ocrItems : sttItems } });
    }
    return route.continue();
  });
}

test("durable history search and status filters narrow the current module", async ({ page, isMobile }) => {
  test.skip(process.env.NEXT_PUBLIC_WORKBENCH_DURABLE !== "1", "run with the durable workbench client enabled");
  await mockHistory(page, [
    work("24a1cbbf-53f8-4a3c-92e0-0fd2ce0711db", "Invoice January.png", "failed"),
    work("7b8f05f0-2d16-45a2-8f20-853f66cc7d8d", "Invoice February.png", "completed"),
    work("326b8a49-bdbc-4cc0-860d-40b850cfd65e", "Receipt.png", "completed"),
  ]);

  await page.goto("/workbench/ocr");
  await openSidebar(page, isMobile);
  await page.getByLabel("Search history").fill("invoice");
  await page.getByLabel("Filter history by status").selectOption("failed");
  await expect(page.getByRole("button", { name: /Invoice January\.png/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Invoice February\.png/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Receipt\.png/i })).toHaveCount(0);
});

test("OCR history keeps the previous pages visible while a retry is queued", async ({ page, isMobile }) => {
  test.skip(process.env.NEXT_PUBLIC_WORKBENCH_DURABLE !== "1", "run with the durable workbench client enabled");
  await mockHistory(page, [originalWork]);
  await page.route(`**/api/jobs/${originalWork.id}/ocr`, (route) => route.fulfill({
    json: {
      attemptId: "472b2b30-34c1-4149-941b-33d2df4f6097",
      pages: [{ pageNumber: 1, status: "completed", originalText: "Kept from the previous attempt", hasImage: false, edit: null }],
    },
  }));

  await page.goto("/workbench/ocr");
  await openSidebar(page, isMobile);
  await page.getByRole("button", { name: /Invoice January\.png/i }).click();
  await expect(page.getByLabel("Edited text")).toHaveValue("Kept from the previous attempt");
  await expect(page.locator(".task-status strong")).toHaveText("Queued");
});

test("owner can retry partial OCR while retaining the earlier page result", async ({ page, isMobile }) => {
  test.skip(process.env.NEXT_PUBLIC_WORKBENCH_DURABLE !== "1", "run with the durable workbench client enabled");
  const partialWork = work(originalWork.id, "Invoice January.png", "partially-completed", originalWork.result);
  await mockHistory(page, [partialWork]);
  await page.route(`**/api/jobs/${originalWork.id}/ocr`, (route) => route.fulfill({
    json: {
      attemptId: "472b2b30-34c1-4149-941b-33d2df4f6097",
      pages: [{ pageNumber: 1, status: "completed", originalText: "Kept from the previous attempt", hasImage: false, edit: null }],
    },
  }));
  await page.route(`**/api/jobs/${originalWork.id}/retry`, (route) => route.fulfill({
    status: 202,
    json: { work: { ...partialWork, status: "queued" } },
  }));

  await page.goto("/workbench/ocr");
  await openSidebar(page, isMobile);
  await page.getByRole("button", { name: /Invoice January\.png/i }).click();
  await expect(page.getByRole("button", { name: "Retry OCR task" })).toBeVisible();
  await page.getByRole("button", { name: "Retry OCR task" }).click();
  const confirmation = page.getByRole("dialog", { name: "Retry OCR task" });
  await confirmation.getByRole("button", { name: "Retry OCR task" }).click();
  await expect(page.locator(".task-status strong")).toHaveText("Queued");
  await expect(page.getByLabel("Edited text")).toHaveValue("Kept from the previous attempt");
});

test("duplicate OCR upload offers existing work or a clearly requested new job", async ({ page }) => {
  test.skip(process.env.NEXT_PUBLIC_WORKBENCH_DURABLE !== "1", "run with the durable workbench client enabled");
  await mockHistory(page, []);
  let uploads = 0;
  let newUploadBody = "";
  await page.route("**/api/jobs", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    uploads += 1;
    if (uploads === 1) return route.fulfill({ status: 409, json: { error: "duplicate-upload", duplicate: work(originalWork.id, "Invoice January.png", "completed") } });
    newUploadBody = route.request().postData() ?? "";
    return route.fulfill({ status: 202, json: { work: work("7008e04c-e429-4113-a845-3a0ea42ed9a1", "invoice.png", "queued") } });
  });

  await page.goto("/workbench/ocr");
  await page.locator("input[type=file]").setInputFiles("tests/fixtures/ocr-sample.png");
  await page.getByRole("button", { name: /Extract text/i }).click();
  const dialog = page.getByRole("dialog", { name: "This file is already in your history" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Open existing work" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Create a new job" })).toBeVisible();
  await expect(uploads).toBe(1);
  await dialog.getByRole("button", { name: "Create a new job" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".file-section-heading p")).toHaveText("invoice.png");
  expect(uploads).toBe(2);
  expect(newUploadBody).toContain('name="allowDuplicate"\r\n\r\ntrue');
});

test("choosing an existing duplicate opens that work without uploading again", async ({ page }) => {
  test.skip(process.env.NEXT_PUBLIC_WORKBENCH_DURABLE !== "1", "run with the durable workbench client enabled");
  await mockHistory(page, []);
  let uploads = 0;
  await page.route("**/api/jobs", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    uploads += 1;
    return route.fulfill({ status: 409, json: { error: "duplicate-upload", duplicate: work(originalWork.id, "Invoice January.png", "completed") } });
  });

  await page.goto("/workbench/ocr");
  await page.locator("input[type=file]").setInputFiles("tests/fixtures/ocr-sample.png");
  await page.getByRole("button", { name: /Extract text/i }).click();
  const dialog = page.getByRole("dialog", { name: "This file is already in your history" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Open existing work" }).click();
  await expect(page.locator(".file-section-heading p")).toHaveText("Invoice January.png");
  expect(uploads).toBe(1);
});
