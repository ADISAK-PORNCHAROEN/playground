import assert from "node:assert/strict";
import { test } from "node:test";
import { sameOrigin } from "../../src/server/origin";

test("only the configured public origin passes behind a proxy", () => {
  const previous = process.env.AUTH_URL;
  try {
    process.env.AUTH_URL = "https://playground.example.com";
    const request = (origin: string) => new Request("http://127.0.0.1:3000/api/jobs", { headers: { origin, "x-forwarded-host": "evil.example" } });
    assert.equal(sameOrigin(request("https://playground.example.com")), true);
    assert.equal(sameOrigin(request("https://evil.example")), false);
    assert.equal(sameOrigin(request("http://playground.example.com")), false);
    process.env.AUTH_URL = ":invalid";
    assert.equal(sameOrigin(request("https://playground.example.com")), false);
  } finally {
    if (previous === undefined) delete process.env.AUTH_URL;
    else process.env.AUTH_URL = previous;
  }
});

test("mutations require a trusted Origin or Referer source", () => {
  const previous = process.env.AUTH_URL;
  try {
    process.env.AUTH_URL = "https://playground.example.com";
    const request = (headers: HeadersInit) => new Request("http://127.0.0.1:3000/api/jobs", { headers });

    assert.equal(sameOrigin(request({})), false);
    assert.equal(
      sameOrigin(request({ referer: "https://playground.example.com/workbench" })),
      true,
    );
    assert.equal(
      sameOrigin(request({ referer: "https://evil.example/workbench" })),
      false,
    );
    assert.equal(
      sameOrigin(request({
        origin: "https://evil.example",
        referer: "https://playground.example.com/workbench",
      })),
      false,
    );
    assert.equal(
      sameOrigin(request({
        origin: "null",
        referer: "https://playground.example.com/workbench",
      })),
      false,
    );
  } finally {
    if (previous === undefined) delete process.env.AUTH_URL;
    else process.env.AUTH_URL = previous;
  }
});
