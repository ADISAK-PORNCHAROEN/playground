import { expect, test, type Page } from "@playwright/test";

type MockWork = {
  id: string;
  service: "ocr";
  title: string;
  status: string;
  retryable?: boolean;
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
      const url = new URL(route.request().url());
      const service = url.searchParams.get("service");
      const query = url.searchParams.get("q")?.trim().toLocaleLowerCase() ?? "";
      const status = url.searchParams.get("status") ?? "all";
      const items = service === "ocr" ? ocrItems : sttItems;
      const filtered = items.filter((item) => {
        const record = item as MockWork;
        return (!query || record.title.toLocaleLowerCase().includes(query)) && (status === "all" || record.status === status);
      });
      return route.fulfill({ json: { items: filtered, nextCursor: null } });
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

test("durable task history searches beyond the loaded page and can load older results", async ({ page, isMobile }) => {
  test.skip(process.env.NEXT_PUBLIC_WORKBENCH_DURABLE !== "1", "run with the durable workbench client enabled");
  const requests: URL[] = [];
  const olderWork = work("60dba7d9-4d0b-4dbe-8e50-1d97f1b3c001", "Older record 126.pdf", "completed");
  const archiveWork = work("60dba7d9-4d0b-4dbe-8e50-1d97f1b3c002", "Deep archive needle.pdf", "failed");
  await page.route("**/api/conversations*", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/jobs*", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const url = new URL(route.request().url());
    requests.push(url);
    if (url.searchParams.get("service") !== "ocr") return route.fulfill({ json: { items: [], nextCursor: null } });
    const query = url.searchParams.get("q")?.toLocaleLowerCase() ?? "";
    if (query) return route.fulfill({ json: { items: [archiveWork], nextCursor: null } });
    if (url.searchParams.has("cursor")) return route.fulfill({ json: { items: [olderWork], nextCursor: null } });
    const firstPage = Array.from({ length: 50 }, (_, index) =>
      work(`60dba7d9-4d0b-4dbe-8e50-1d97f1b3${String(index + 10).padStart(4, "0")}`, `Recent record ${index + 1}.pdf`, "completed"),
    );
    return route.fulfill({ json: { items: firstPage, nextCursor: "older-page" } });
  });

  await page.goto("/workbench/ocr");
  await openSidebar(page, isMobile);
  await expect(page.getByRole("button", { name: /Recent record 1\.pdf/i })).toBeVisible();
  await page.getByRole("button", { name: "Load more history" }).click();
  await expect(page.getByRole("button", { name: /Older record 126\.pdf/i })).toBeVisible();
  await page.getByLabel("Search history").fill("archive needle");
  await page.getByLabel("Filter history by status").selectOption("failed");
  await expect(page.getByRole("button", { name: /Deep archive needle\.pdf/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Recent record/i })).toHaveCount(0);
  expect(requests.some((url) => url.searchParams.get("q") === "archive needle" && url.searchParams.get("status") === "failed")).toBe(true);
  expect(requests.some((url) => url.searchParams.get("cursor") === "older-page")).toBe(true);
});

test("a stale history refresh preserves the latest filter page and its pagination", async ({ page, isMobile }) => {
  test.skip(process.env.NEXT_PUBLIC_WORKBENCH_DURABLE !== "1", "run with the durable workbench client enabled");
  const initialWork = work("60dba7d9-4d0b-4dbe-8e50-1d97f1b3a101", "Initial snapshot.pdf", "completed");
  const staleFilterWork = work("60dba7d9-4d0b-4dbe-8e50-1d97f1b3a102", "Stale filter result.pdf", "completed");
  const currentFilterWork = work("60dba7d9-4d0b-4dbe-8e50-1d97f1b3a103", "Current filter first page.pdf", "completed");
  const nextFilterWork = work("60dba7d9-4d0b-4dbe-8e50-1d97f1b3a104", "Current filter second page.pdf", "completed");
  const requests: URL[] = [];
  let signalInitialRequest!: () => void;
  let releaseInitialRequest!: () => void;
  let signalInitialResponse!: () => void;
  let signalStaleFilterRequest!: () => void;
  let releaseStaleFilterRequest!: () => void;
  let signalStaleFilterResponse!: () => void;
  const initialRequestSeen = new Promise<void>((resolve) => { signalInitialRequest = resolve; });
  const initialGate = new Promise<void>((resolve) => { releaseInitialRequest = resolve; });
  const initialResponseSent = new Promise<void>((resolve) => { signalInitialResponse = resolve; });
  const staleFilterRequestSeen = new Promise<void>((resolve) => { signalStaleFilterRequest = resolve; });
  const staleFilterGate = new Promise<void>((resolve) => { releaseStaleFilterRequest = resolve; });
  const staleFilterResponseSent = new Promise<void>((resolve) => { signalStaleFilterResponse = resolve; });

  await page.route("**/api/conversations*", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/jobs*", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const url = new URL(route.request().url());
    requests.push(url);
    const service = url.searchParams.get("service");
    const query = url.searchParams.get("q") ?? "";
    const cursor = url.searchParams.get("cursor");
    if (service !== "ocr") return route.fulfill({ json: { items: [], nextCursor: null } });
    if (!query && !cursor) {
      signalInitialRequest();
      await initialGate;
      await route.fulfill({ json: { items: [initialWork], nextCursor: "initial-page" } });
      signalInitialResponse();
      return;
    }
    if (query === "older" && !cursor) {
      signalStaleFilterRequest();
      await staleFilterGate;
      await route.fulfill({ json: { items: [staleFilterWork], nextCursor: "stale-page" } });
      signalStaleFilterResponse();
      return;
    }
    if (query === "current" && cursor === "current-page-2") {
      return route.fulfill({ json: { items: [nextFilterWork], nextCursor: null } });
    }
    if (query === "current") {
      return route.fulfill({ json: { items: [currentFilterWork], nextCursor: "current-page-2" } });
    }
    return route.fulfill({ json: { items: [], nextCursor: null } });
  });

  await page.goto("/workbench/ocr");
  await openSidebar(page, isMobile);
  await initialRequestSeen;
  await page.getByLabel("Search history").fill("older");
  await staleFilterRequestSeen;
  await page.getByLabel("Search history").fill("current");
  await expect(page.getByRole("button", { name: /Current filter first page\.pdf/i })).toBeVisible();

  releaseStaleFilterRequest();
  await staleFilterResponseSent;
  await expect(page.getByRole("button", { name: /Stale filter result\.pdf/i })).toHaveCount(0);

  releaseInitialRequest();
  await initialResponseSent;
  await expect(page.getByRole("button", { name: /Current filter first page\.pdf/i })).toBeVisible();
  await page.getByRole("button", { name: "Load more history" }).click();
  await expect(page.getByRole("button", { name: /Current filter second page\.pdf/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Current filter first page\.pdf/i })).toBeVisible();
  expect(requests.some((url) =>
    url.searchParams.get("q") === "current" && url.searchParams.get("cursor") === "current-page-2",
  )).toBe(true);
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
  partialWork.retryable = true;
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

test("failed task history exposes retry only when the server marks that failure retryable", async ({ page, isMobile }) => {
  test.skip(process.env.NEXT_PUBLIC_WORKBENCH_DURABLE !== "1", "run with the durable workbench client enabled");
  const retryable = work("24a1cbbf-53f8-4a3c-92e0-0fd2ce0711db", "Retryable failure.pdf", "failed");
  retryable.retryable = true;
  const unsupported = work("7b8f05f0-2d16-45a2-8f20-853f66cc7d8d", "Unsupported failure.pdf", "failed");
  unsupported.retryable = false;
  await mockHistory(page, [retryable, unsupported]);

  await page.goto("/workbench/ocr");
  await openSidebar(page, isMobile);
  await page.getByRole("button", { name: /Unsupported failure\.pdf/i }).click();
  await expect(page.getByRole("button", { name: "Retry failed task" })).toHaveCount(0);
  await openSidebar(page, isMobile);
  await page.getByRole("button", { name: /Retryable failure\.pdf/i }).click();
  await expect(page.getByRole("button", { name: "Retry failed task" })).toBeVisible();
  await page.getByRole("button", { name: "Retry failed task" }).click();
  await expect(page.getByRole("dialog").getByText("Retry this failed task? Processing may start again or resume checking the existing job.")).toBeVisible();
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
