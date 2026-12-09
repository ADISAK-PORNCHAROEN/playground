import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test.use({ httpCredentials: undefined, trace: "off", screenshot: "off", video: "off" });

const trustedOrigin = "http://localhost:3199";

test("signed-in owner can upload, inspect and delete an isolated OCR job", async ({ page }) => {
  test.skip(!process.env.TEST_OWNER_USERNAME || !process.env.TEST_OWNER_PASSWORD || !process.env.E2E_JOB_SCHEMA, "isolated job fixtures required");
  await page.goto("/api/auth/signin");
  await page.getByRole("button", { name: /keycloak/i }).click();
  await page.locator("#username").fill(process.env.TEST_OWNER_USERNAME ?? "");
  await page.locator("#password").fill(process.env.TEST_OWNER_PASSWORD ?? "");
  await page.locator("#kc-login").click();
  await page.waitForURL("http://localhost:3199/**");
  const response = await page.request.post("/api/jobs", {
    headers: { Origin: trustedOrigin },
    multipart: { service: "ocr", file: { name: "synthetic.png", mimeType: "image/png", buffer: await readFile("tests/fixtures/ocr-sample.png") } },
  });
  expect(response.status()).toBe(202);
  const created = await response.json();
  expect(created.work.status).toBe("queued");
  const id: string = created.work.id;
  const list = await page.request.get("/api/jobs?service=ocr");
  expect(list.status()).toBe(200);
  expect((await list.json()).items.map((work: { id: string }) => work.id)).toContain(id);
  const detail = await page.request.get(`/api/jobs/${id}`);
  expect(detail.status()).toBe(200);
  const deletion = await page.request.delete(`/api/jobs/${id}`, { headers: { Origin: trustedOrigin } });
  expect(deletion.status()).toBe(202);
  expect((await deletion.json()).status).toBe("deleting");
  expect((await page.request.get(`/api/jobs/${id}`)).status()).toBe(404);
});
