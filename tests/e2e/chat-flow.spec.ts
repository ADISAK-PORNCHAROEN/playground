import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, request, test } from "@playwright/test";
import { watchSameOriginRequests } from "../support/browser-network";
import { openWorkbenchSidebar } from "../support/workbench-ui";

test.use({ trace: "off", screenshot: "off", video: "off" });
test.setTimeout(180_000);
test.describe.configure({ mode: "serial" });
const originHeader = { Origin: "http://localhost:3199" };

test("conversation keeps earlier messages across turns and reopening", async ({ page }) => {
  test.skip(!process.env.TEST_OWNER_USERNAME || !process.env.TEST_OWNER_PASSWORD || !process.env.E2E_JOB_SCHEMA, "isolated chat fixtures required");
  await page.goto("/api/auth/signin");
  await page.getByRole("button", { name: /keycloak/i }).click();
  await page.locator("#username").fill(process.env.TEST_OWNER_USERNAME ?? "");
  await page.locator("#password").fill(process.env.TEST_OWNER_PASSWORD ?? "");
  await page.locator("#kc-login").click();
  await page.waitForURL("http://localhost:3199/**");
  const created = await page.request.post("/api/conversations", { headers: originHeader });
  expect(created.status()).toBe(201);
  const id: string = (await created.json()).conversation.id;
  const key = randomUUID();
  const first = await page.request.post(`/api/conversations/${id}/messages`, { headers: originHeader, multipart: { idempotencyKey: key, message: "Remember the test code CLOUD-7426. Reply only OK." }, timeout: 75000 });
  expect(first.status()).toBe(200);
  const retry = await page.request.post(`/api/conversations/${id}/messages`, { headers: originHeader, multipart: { idempotencyKey: key, message: "Remember the test code CLOUD-7426. Reply only OK." }, timeout: 75000 });
  expect(retry.status()).toBe(200);
  expect((await retry.json()).messages).toHaveLength(2);
  const second = await page.request.post(`/api/conversations/${id}/messages`, { headers: originHeader, multipart: { idempotencyKey: randomUUID(), message: "What test code did I give you? Reply only the code." }, timeout: 75000 });
  expect(second.status()).toBe(200);
  const turns = (await second.json()).messages;
  expect(turns).toHaveLength(4);
  expect(turns[3].content.trim().length).toBeGreaterThan(0);
  if (process.env.TEST_CHAT_MOCK === "1") expect(turns[3].content).toContain("CLOUD-7426");
  const reopened = await page.request.get(`/api/conversations/${id}`);
  expect(reopened.status()).toBe(200);
  expect((await reopened.json()).messages).toHaveLength(4);
  if (process.env.TEST_CHAT_MOCK === "1") {
    const failed = await page.request.post(`/api/conversations/${id}/messages`, { headers: originHeader, multipart: { idempotencyKey: randomUUID(), message: "simulate upstream failure" } });
    expect(failed.status()).toBe(429);
    expect((await (await page.request.get(`/api/conversations/${id}`)).json()).messages).toHaveLength(4);
  }
  expect((await page.request.delete(`/api/conversations/${id}`, { headers: originHeader })).status()).toBe(204);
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
  const assertSameOriginRequests = watchSameOriginRequests(page);
  const composerNote = page.locator(".composer-note");
  await expect(composerNote).toContainText("up to 40 previous messages plus your new message");
  await expect(composerNote).toContainText("may not use earlier turns");
  await expect(composerNote).toContainText("One file per conversation");
  await expect(composerNote).toContainText("without owner scoping or a verified cleanup policy");
  await expect(composerNote).toContainText("billing and retention tier is unverified");
  await expect(composerNote).toContainText("synthetic or non-sensitive content only");
  const composer = page.getByLabel("Your message");
  await composer.fill("Remember the test code CLOUD-7426. Reply only OK.");
  await page.locator("#chat-file").setInputFiles("tests/fixtures/ocr-sample.png");
  await expect(page.getByRole("img", { name: "Preview of ocr-sample.png" })).toBeVisible();
  await expect(page.locator('input[type="url"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Send message" }).click();
  const assistantReply = page.locator(".assistant-turn p").last();
  await expect(assistantReply).toBeVisible({ timeout: 75000 });
  if (process.env.TEST_CHAT_MOCK === "1") {
    await expect(assistantReply).toHaveText("OK — received ocr-sample.png");
  } else {
    await expect(assistantReply).toHaveText(/\S+/);
  }
  const messageImage = page.locator(".user-message img[alt='ocr-sample.png']");
  await expect(messageImage).toBeVisible();
  const imageUrl = await messageImage.getAttribute("src");
  expect(imageUrl).toMatch(/^\/api\/conversations\/[^/]+\/messages\/[^/]+\/attachment$/);
  const conversationId = imageUrl?.match(/^\/api\/conversations\/([^/]+)\//)?.[1];
  expect(conversationId).toBeTruthy();
  const storedImage = await page.request.get(imageUrl ?? "");
  expect(storedImage.status()).toBe(200);
  expect(storedImage.headers()["content-type"]).toBe("image/png");
  expect((await storedImage.body()).byteLength).toBeGreaterThan(8);
  await expect.poll(() => messageImage.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator(".user-message")).toContainText("Remember the test code CLOUD-7426. Reply only OK.");
  await expect(page.locator(".user-message")).not.toContainText("Attached document:");
  await expect(page.locator("#chat-file")).toBeDisabled();
  const secondAttachment = await page.request.post(`/api/conversations/${conversationId}/messages`, {
    headers: originHeader,
    multipart: {
      idempotencyKey: randomUUID(),
      message: "Try to add a second file.",
      file: { name: "ocr-sample.png", mimeType: "image/png", buffer: await readFile("tests/fixtures/ocr-sample.png") },
    },
  });
  expect(secondAttachment.status()).toBe(409);
  expect((await (await page.request.get(`/api/conversations/${conversationId}`)).json()).messages).toHaveLength(2);
  await composer.fill("What test code did I give you? Reply only the code.");
  await page.getByRole("button", { name: "Send message" }).click();
  const followUpReply = page.locator(".assistant-turn p").last();
  await expect(followUpReply).toBeVisible({ timeout: 75000 });
  if (process.env.TEST_CHAT_MOCK === "1") {
    await expect(followUpReply).toHaveText("CLOUD-7426");
  } else {
    await expect(followUpReply).toHaveText(/\S+/);
  }
  await expect(page.locator(".assistant-turn p")).toHaveCount(2);
  await openWorkbenchSidebar(page);
  await page.getByRole("button", { name: "New chat" }).click();
  await openWorkbenchSidebar(page);
  await page.getByRole("button", { name: /Remember the test code CLOUD-7426/ }).click();
  await expect(page.locator(".assistant-turn p")).toHaveCount(2);
  await expect(page.locator(".user-message img[alt='ocr-sample.png']")).toBeVisible();
  const reopenedImageUrl = await page.locator(".user-message img[alt='ocr-sample.png']").getAttribute("src");
  const anonymous = await request.newContext();
  const absoluteImageUrl = new URL(reopenedImageUrl ?? "", page.url()).toString();
  expect((await anonymous.get(absoluteImageUrl)).status()).toBe(401);
  await anonymous.dispose();
  await page.getByRole("button", { name: "Delete conversation" }).click();
  const confirmation = page.getByRole("dialog", { name: "Delete conversation" });
  await expect(confirmation).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirmation).toHaveCount(0);
  await page.getByRole("button", { name: "Delete conversation" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator(".assistant-turn p")).toHaveCount(2);
  await page.getByRole("button", { name: "Delete conversation" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete conversation" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(async () => (await page.request.get("/api/conversations/" + conversationId)).status()).toBe(404);
  expect((await page.request.get(reopenedImageUrl ?? "")).status()).toBe(404);
  assertSameOriginRequests();
});
