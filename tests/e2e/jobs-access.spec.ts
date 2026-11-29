import { expect, test } from "@playwright/test";

test.use({ httpCredentials: undefined, trace: "off", screenshot: "off", video: "off" });

test("job data and mutations require a session", async ({ request }) => {
  const id = "b219dc48-0529-4939-8dbe-a0dc89e566e0";
  for (const response of [
    await request.get("/api/jobs?service=ocr"),
    await request.post("/api/jobs"),
    await request.get(`/api/jobs/${id}`),
    await request.delete(`/api/jobs/${id}`),
    await request.post(`/api/jobs/${id}/retry`),
  ]) {
    expect(response.status()).toBe(401);
  }
});
