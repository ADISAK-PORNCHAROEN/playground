import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test.use({ trace: "off", screenshot: "off", video: "off" });
test.setTimeout(180_000);
test.describe.configure({ mode: "serial" });

test("conversation keeps earlier messages across turns and reopening", async ({ page }) => {
  test.skip(!process.env.TEST_OWNER_USERNAME || !process.env.TEST_OWNER_PASSWORD || !process.env.E2E_JOB_SCHEMA, "isolated chat fixtures required");
  await page.goto("/api/auth/signin");
  await page.getByRole("button", { name: /keycloak/i }).click();
  await page.locator("#username").fill(process.env.TEST_OWNER_USERNAME ?? "");
  await page.locator("#password").fill(process.env.TEST_OWNER_PASSWORD ?? "");
  await page.locator("#kc-login").click();
  await page.waitForURL("http://localhost:3199/**");
  const created = await page.request.post("/api/conversations");
  expect(created.status()).toBe(201);
  const id: string = (await created.json()).conversation.id;
  const key = randomUUID();
  const first = await page.request.post(`/api/conversations/${id}/messages`, { data: { idempotencyKey: key, message: "Remember the test code CLOUD-7426. Reply only OK." }, timeout: 75000 });
  expect(first.status()).toBe(200);
  const retry = await page.request.post(`/api/conversations/${id}/messages`, { data: { idempotencyKey: key, message: "Remember the test code CLOUD-7426. Reply only OK." }, timeout: 75000 });
  expect(retry.status()).toBe(200);
  expect((await retry.json()).messages).toHaveLength(2);
  const second = await page.request.post(`/api/conversations/${id}/messages`, { data: { idempotencyKey: randomUUID(), message: "What test code did I give you? Reply only the code." }, timeout: 75000 });
  expect(second.status()).toBe(200);
  const turns = (await second.json()).messages;
  expect(turns).toHaveLength(4);
  expect(turns[3].content).toContain("CLOUD-7426");
  const reopened = await page.request.get(`/api/conversations/${id}`);
  expect(reopened.status()).toBe(200);
  expect((await reopened.json()).messages).toHaveLength(4);
  if (process.env.TEST_CHAT_MOCK === "1") {
    const failed = await page.request.post(`/api/conversations/${id}/messages`, { data: { idempotencyKey: randomUUID(), message: "simulate upstream failure" } });
    expect(failed.status()).toBe(429);
    expect((await (await page.request.get(`/api/conversations/${id}`)).json()).messages).toHaveLength(4);
  }
  expect((await page.request.delete(`/api/conversations/${id}`)).status()).toBe(204);
});

test("owner can use chat and reopen a conversation from the sidebar", async ({ page }) => {
  test.skip(!process.env.TEST_OWNER_USERNAME || !process.env.TEST_OWNER_PASSWORD || !process.env.E2E_JOB_SCHEMA, "isolated chat fixtures required");
  await page.goto("/api/auth/signin");
  await page.getByRole("button", { name: /keycloak/i }).click();
  await page.locator("#username").fill(process.env.TEST_OWNER_USERNAME ?? "");
  await page.locator("#password").fill(process.env.TEST_OWNER_PASSWORD ?? "");
  await page.locator("#kc-login").click();
  await page.waitForURL("http://localhost:3199/**");
  await page.goto("/workbench");
  const composer = page.getByLabel("Your message");
  await composer.fill("Remember the test code CLOUD-7426. Reply only OK.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("OK", { exact: true })).toBeVisible({ timeout: 75000 });
  await composer.fill("What test code did I give you? Reply only the code.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("CLOUD-7426", { exact: true })).toBeVisible({ timeout: 75000 });
  await page.getByRole("button", { name: "New chat" }).click();
  await page.getByRole("button", { name: /Remember the test code CLOUD-7426/ }).click();
  await expect(page.getByText("CLOUD-7426", { exact: true })).toBeVisible();
});
