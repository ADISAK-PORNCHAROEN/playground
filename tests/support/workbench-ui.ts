import type { Page } from "@playwright/test";

export async function selectWorkbenchService(page: Page, label: string): Promise<void> {
  const serviceButton = page.getByRole("button", { name: label, exact: true });
  if ((await serviceButton.getAttribute("aria-pressed")) === "true") return;
  if ((page.viewportSize()?.width ?? 1024) <= 760) {
    await page.getByRole("button", { name: "Open sidebar" }).click();
  }
  if ((await serviceButton.getAttribute("aria-pressed")) !== "true") {
    await serviceButton.click();
  }
}

export async function openWorkbenchSidebar(page: Page): Promise<void> {
  if (
    (page.viewportSize()?.width ?? 1024) <= 760 ||
    !(await page.getByRole("button", { name: "New chat" }).isVisible())
  ) {
    await page.getByRole("button", { name: "Open sidebar" }).click();
  }
}
