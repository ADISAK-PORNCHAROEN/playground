import assert from "node:assert/strict";
import test from "node:test";

import {
  isTrustedKeycloakDiscovery,
  isTrustedKeycloakRequest,
} from "../../src/server/auth/transport";

const privateIssuer = new URL("http://192.168.1.112:8081/realms/playground");

test("private HTTP Keycloak endpoints are allowed for the configured private issuer", () => {
  assert.equal(
    isTrustedKeycloakRequest(
      new URL("http://192.168.1.112:8081/realms/playground/protocol/openid-connect/token"),
      privateIssuer,
    ),
    true,
  );
});

test("Keycloak requests cannot leave the configured origin or realm path", () => {
  assert.equal(
    isTrustedKeycloakRequest(
      new URL("http://attacker.invalid/realms/playground/protocol/openid-connect/token"),
      privateIssuer,
    ),
    false,
  );
  assert.equal(
    isTrustedKeycloakRequest(
      new URL("http://192.168.1.112:8081/admin/realms"),
      privateIssuer,
    ),
    false,
  );
});

test("Keycloak OIDC discovery must match the configured issuer and origin", () => {
  const metadata = {
    issuer: privateIssuer.href,
    authorization_endpoint:
      "http://192.168.1.112:8081/realms/playground/protocol/openid-connect/auth",
    token_endpoint:
      "http://192.168.1.112:8081/realms/playground/protocol/openid-connect/token",
    userinfo_endpoint:
      "http://192.168.1.112:8081/realms/playground/protocol/openid-connect/userinfo",
    jwks_uri:
      "http://192.168.1.112:8081/realms/playground/protocol/openid-connect/certs",
  };

  assert.equal(
    isTrustedKeycloakDiscovery(metadata, privateIssuer),
    true,
  );
  assert.equal(
    isTrustedKeycloakDiscovery(
      { ...metadata, authorization_endpoint: "https://attacker.invalid/auth" },
      privateIssuer,
    ),
    false,
  );
  assert.equal(
    isTrustedKeycloakDiscovery(
      { ...metadata, issuer: "http://192.168.1.112:8081/realms/another" },
      privateIssuer,
    ),
    false,
  );
});
