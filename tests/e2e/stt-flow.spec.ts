import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { watchSameOriginRequests } from "../support/browser-network";
import { openWorkbenchSidebar, selectWorkbenchService } from "../support/workbench-ui";

test.use({ httpCredentials: undefined, trace: "off", screenshot: "off", video: "off" });
test.setTimeout(300_000);

const trustedOrigin = "http://localhost:3199";

test("STT finishes in the worker, retains private audio and transcript, then deletes the uploaded job", async ({ page, playwright }) => {
  test.skip(!process.env.TEST_OWNER_USERNAME || !process.env.TEST_OWNER_PASSWORD || !process.env.E2E_JOB_SCHEMA || !process.env.STT_DELETE_TOKEN, "isolated STT worker fixtures and upstream cleanup token required");
  if (process.env.AUTH_ENFORCE_OWNER === "true") {
    await page.goto("/workbench");
    await expect(page).toHaveURL(/\/api\/auth\/signin/);
    expect((await page.request.get("/api/jobs?service=stt")).status()).toBe(401);
  }
  await page.goto("/api/auth/signin");
  await page.getByRole("button", { name: /keycloak/i }).click();
  await page.locator("#username").fill(process.env.TEST_OWNER_USERNAME ?? "");
  await page.locator("#password").fill(process.env.TEST_OWNER_PASSWORD ?? "");
  await page.locator("#kc-login").click();
  await page.waitForURL("http://localhost:3199/**");
  await page.goto("/workbench");
  const assertSameOriginRequests = watchSameOriginRequests(page);
  await selectWorkbenchService(page, "Speech to text");
  const fixturePath = process.env.STT_E2E_FILE || "tests/fixtures/stt-sample.wav";
  const fixtureName = fixturePath.split(/[\\/]/).at(-1) ?? "stt-sample.wav";
  const completionTimeout = fixtureName.toLowerCase().endsWith(".mp4") ? 900_000 : 240_000;
  test.setTimeout(completionTimeout + 60_000);
  const accept = await page.locator("#file").getAttribute("accept");
  expect(accept).toContain(".mp4");
  expect(accept).toContain("video/mp4");
  await page.locator("#file").setInputFiles(fixturePath);
  const accepted = page.waitForResponse((response) => response.url().endsWith("/api/jobs") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Transcribe audio" }).click();
  const created = await accepted;
  expect(created.status()).toBe(202);
  const id: string = (await created.json()).work.id;
  await expect(page.getByRole("region", { name: "Processing progress" })).toBeVisible();
  await selectWorkbenchService(page, "AI Chat");
  await expect.poll(async () => {
    const response = await page.request.get(`/api/jobs/${id}`);
    return response.status() === 200 ? (await response.json()).work.status : "unavailable";
  }, { timeout: completionTimeout, intervals: [1000, 3000] }).toBe("completed");
  const detail = await page.request.get(`/api/jobs/${id}`);
  const data = await detail.json();
  expect(data.work.result).toBeTruthy();
  expect(typeof data.work.result.segments).toBe("object");
  expect(Array.isArray(data.work.result.segments)).toBe(true);
  const transcript = data.work.result.segments.map((segment: { text?: unknown }) => typeof segment.text === "string" ? segment.text : "").join(" ").trim();
  expect(transcript.length).toBeGreaterThan(0);

  await page.reload();
  await selectWorkbenchService(page, "Speech to text");
  await openWorkbenchSidebar(page);
  await page.getByRole("button", { name: fixtureName }).click();
  await expect(page.getByText(transcript, { exact: false })).toBeVisible();
  const reviewResponse = await page.request.get(`/api/jobs/${id}/transcript`);
  expect(reviewResponse.status()).toBe(200);
  const review = await reviewResponse.json();
  expect(review.segments.length).toBeGreaterThan(0);
  const audioResponse = await page.request.get(`/api/jobs/${id}/audio`);
  expect(audioResponse.status()).toBe(200);
  expect(await audioResponse.body()).toEqual(await readFile(fixturePath));
  if (process.env.AUTH_ENFORCE_OWNER === "true") {
    const anonymous = await playwright.request.newContext({ baseURL: "http://localhost:3199" });
    try {
      expect((await anonymous.get(`/api/jobs/${id}/audio`)).status()).toBe(401);
      expect((await anonymous.get(`/api/jobs/${id}/transcript`)).status()).toBe(401);
    } finally {
      await anonymous.dispose();
    }
  }
  const mediaElement = page.locator(fixtureName.toLowerCase().endsWith(".mp4") ? "video" : "audio");
  await expect(mediaElement).toBeVisible();
  const changed = review.texts.map((text: string, index: number) => index === 0 ? `${text} corrected` : text);
  expect((await page.request.put(`/api/jobs/${id}/transcript`, { headers: { Origin: trustedOrigin }, data: { revision: review.revision, texts: changed } })).status()).toBe(200);
  expect((await page.request.put(`/api/jobs/${id}/transcript`, { headers: { Origin: trustedOrigin }, data: { revision: review.revision, texts: review.texts } })).status()).toBe(409);
  const reopened = await (await page.request.get(`/api/jobs/${id}/transcript`)).json();
  expect(reopened.texts).toEqual(changed);
  expect(reopened.segments).toEqual(review.segments);
  await expect.poll(
    () => mediaElement.evaluate((media: HTMLMediaElement) => media.readyState >= 1),
    { timeout: 30_000 },
  ).toBeTruthy();
  for (const name of ["Original TXT", "Edited TXT"]) {
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name }).click();
    expect((await download).suggestedFilename()).toBe(name.startsWith("Original") ? "original.txt" : "edited.txt");
  }
  const hasTimestamps = review.segments.every((segment: { start?: unknown; end?: unknown }) => typeof segment.start === "number" && typeof segment.end === "number");
  if (hasTimestamps) {
    const firstTimed = review.segments[0] as { start: number; end: number };
    await page.getByRole("button", { name: `${firstTimed.start.toFixed(2)}s` }).click();
    const seekPosition = await mediaElement.evaluate((media: HTMLMediaElement) => { media.pause(); return media.currentTime; });
    expect(Math.abs(seekPosition - firstTimed.start)).toBeLessThan(0.5);
    for (const name of ["Original SRT", "Edited SRT"]) {
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name }).click();
      expect((await download).suggestedFilename()).toBe(name.startsWith("Original") ? "original.srt" : "edited.srt");
    }
  } else {
    await expect(page.getByText(/Timestamps are unavailable/i)).toBeVisible();
  }
  await page.getByRole("button", { name: "Delete task" }).click();
  const confirmation = page.getByRole("dialog", { name: "Delete task" });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Delete task" }).click();
  const deleted = page.waitForResponse((response) => response.url().endsWith(`/api/jobs/${id}`) && response.request().method() === "DELETE");
  await page.getByRole("dialog").getByRole("button", { name: "Delete task" }).click();
  expect((await deleted).status()).toBe(202);
  const schema = process.env.E2E_JOB_SCHEMA ?? "";
  if (!/^playground_e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Isolated STT schema is missing");
  const pool = new Pool({ connectionString: process.env.E2E_ISOLATED_DATABASE_URL, connectionTimeoutMillis: 5000 });
  try {
    await expect.poll(async () => {
      const { rows } = await pool.query(
        `SELECT status, storage_cleanup_status, upstream_cleanup_status FROM "${schema}".works WHERE id = $1`,
        [id],
      );
      const row = rows[0];
      return row && {
        status: row.status,
        storage: row.storage_cleanup_status,
        upstream: row.upstream_cleanup_status,
      };
    }, { timeout: 60_000, intervals: [500, 1000] }).toEqual({
      status: "deleted",
      storage: "confirmed",
      upstream: "confirmed",
    });
  } finally {
    await pool.end();
  }

  if (process.env.AUTH_ENFORCE_OWNER === "true") {
    await page.addStyleTag({ content: "nextjs-portal { pointer-events: none !important; }" });
    await openWorkbenchSidebar(page);
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL("http://localhost:3199/");
    expect((await page.request.get("/api/jobs?service=stt")).status()).toBe(401);
  }
  assertSameOriginRequests();
});
