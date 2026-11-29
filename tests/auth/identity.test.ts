import assert from "node:assert/strict";
import test from "node:test";

import {
  isOwnerEnforcementEnabled,
  ownerForSubject,
  parseOwnerSubject,
} from "../../src/server/auth/identity";

test("owner identity is granted only for the configured Keycloak subject", () => {
  assert.deepEqual(ownerForSubject("owner-123", "owner-123"), {
    subject: "owner-123",
  });
  assert.equal(ownerForSubject("another-user", "owner-123"), null);
});

test("missing or malformed owner configuration fails closed", () => {
  assert.equal(ownerForSubject("owner-123", undefined), null);
  assert.equal(ownerForSubject("owner-123", ""), null);
  assert.equal(ownerForSubject("owner-123", " owner-123"), null);
});

test("subjects reject empty, padded, control-character, and oversized values", () => {
  assert.equal(parseOwnerSubject(""), null);
  assert.equal(parseOwnerSubject(" owner-123"), null);
  assert.equal(parseOwnerSubject("owner-123\n"), null);
  assert.equal(parseOwnerSubject("x".repeat(256)), null);
  assert.equal(parseOwnerSubject("owner-123"), "owner-123");
});

test("owner enforcement requires the explicit true setting", () => {
  assert.equal(isOwnerEnforcementEnabled("true"), true);
  assert.equal(isOwnerEnforcementEnabled("false"), false);
  assert.equal(isOwnerEnforcementEnabled(undefined), false);
  assert.equal(isOwnerEnforcementEnabled("TRUE"), false);
});
