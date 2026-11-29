import { expect, test } from "@playwright/test";

test("visitor can discover the three tools", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /better thinking/i })).toBeVisible();
  await expect(page.getByRole("link", { name: /Document OCR/i })).toBeVisible();
  await expect(page.getByRole("link", { name: /Speech to text/i })).toBeVisible();
});

test("owner can navigate each workspace on desktop and mobile", async ({ page, isMobile }) => {
  await page.goto("/workbench");
  await expect(page.getByRole("heading", { name: /what can i help with/i })).toBeVisible();
  if (isMobile) await page.getByRole("button", { name: "Open sidebar" }).click();
  await page.getByRole("button", { name: "Document OCR" }).click();
  await expect(page).toHaveURL(/\/workbench\/ocr$/);
  await expect(page.getByRole("heading", { name: "Document OCR" })).toBeVisible();
  await expect(page.getByLabel(/choose a file to upload/i)).toBeAttached();
  if (isMobile) await page.getByRole("button", { name: "Open sidebar" }).click();
  await page.getByRole("button", { name: "Speech to text" }).click();
  await expect(page).toHaveURL(/\/workbench\/stt$/);
  await expect(page.getByRole("heading", { name: "Speech to text" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Transcribe audio" })).toBeVisible();
});

test("language selection survives reload", async ({ page, isMobile }) => {
  await page.goto("/workbench");
  if (isMobile) await page.getByRole("button", { name: "Open sidebar" }).click();
  await page.getByRole("button", { name: "ไทย" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "th");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "th");
});

test("each workspace opens directly and survives reload", async ({ page }) => {
  for (const [path, heading] of [
    ["chat", /what can i help with/i],
    ["ocr", /document ocr/i],
    ["stt", /speech to text/i],
  ] as const) {
    await page.goto(`/workbench/${path}`);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
  }
});
