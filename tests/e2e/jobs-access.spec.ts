import { expect, test } from "@playwright/test";

test.use({ trace: "off", screenshot: "off", video: "off" });

const trustedOrigin = "http://localhost:3199";

test("protected data and mutations require a session", async ({ playwright }) => {
  const id = "b219dc48-0529-4939-8dbe-a0dc89e566e0";
  const conversationId = "3bba00a2-0a36-4317-a4ca-93bdbd380c1e";
  const messageId = "ed5e4a8d-ca64-49bb-9c77-42bdb9910ee0";
  const anonymous = await playwright.request.newContext({ baseURL: trustedOrigin });
  try {
    const responses = [
      await anonymous.get("/api/jobs?service=ocr"),
      await anonymous.post("/api/jobs", { headers: { Origin: trustedOrigin } }),
      await anonymous.get(`/api/jobs/${id}`),
      await anonymous.delete(`/api/jobs/${id}`, { headers: { Origin: trustedOrigin } }),
      await anonymous.post(`/api/jobs/${id}/retry`, { headers: { Origin: trustedOrigin } }),
      await anonymous.get(`/api/jobs/${id}/ocr`),
      await anonymous.get(`/api/jobs/${id}/ocr/1`),
      await anonymous.get(`/api/jobs/${id}/audio`),
      await anonymous.get(`/api/jobs/${id}/transcript`),
      await anonymous.get("/api/conversations"),
      await anonymous.post("/api/conversations", { headers: { Origin: trustedOrigin } }),
      await anonymous.get(`/api/conversations/${conversationId}`),
      await anonymous.delete(`/api/conversations/${conversationId}`, { headers: { Origin: trustedOrigin } }),
      await anonymous.get(`/api/conversations/${conversationId}/messages/${messageId}/attachment`),
    ];

    for (const response of responses) {
      expect(response.status(), response.url()).toBe(401);
    }
  } finally {
    await anonymous.dispose();
  }
});

test("demo APIs require the configured owner when Keycloak enforcement is enabled", async ({ playwright }) => {
  test.skip(process.env.AUTH_ENFORCE_OWNER !== "true", "owner-enforced test mode required");
  const anonymous = await playwright.request.newContext({ baseURL: trustedOrigin });
  try {
    const responses = [
      await anonymous.get("/api/demo/history"),
      await anonymous.post("/api/demo", { headers: { Origin: trustedOrigin } }),
      await anonymous.post("/api/demo/history", { headers: { Origin: trustedOrigin } }),
    ];

    for (const response of responses) {
      expect(response.status(), response.url()).toBe(401);
    }
  } finally {
    await anonymous.dispose();
  }
});

test("job mutations reject missing and cross-origin browser sources", async ({ playwright }) => {
  const anonymous = await playwright.request.newContext({ baseURL: trustedOrigin });
  try {
    const responses = [
      await anonymous.post("/api/jobs"),
      await anonymous.post("/api/jobs", { headers: { Origin: "https://evil.example" } }),
    ];

    for (const response of responses) {
      expect(response.status(), response.url()).toBe(403);
    }
  } finally {
    await anonymous.dispose();
  }
});
