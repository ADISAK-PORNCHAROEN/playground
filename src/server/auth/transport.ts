import { isIP } from "node:net";

function issuerPath(issuer: URL): string {
  const path = issuer.pathname.replace(/\/+$/, "");
  return path || "/";
}

function isPrivateNetworkHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host === "::1") {
    return true;
  }

  if (isIP(host) !== 4) {
    return false;
  }

  const [first, second] = host.split(".").map(Number);
  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    first === 127
  );
}

export function isTrustedKeycloakRequest(
  requestUrl: URL,
  issuer: URL,
): boolean {
  if (
    requestUrl.origin !== issuer.origin ||
    requestUrl.username !== "" ||
    requestUrl.password !== "" ||
    requestUrl.hash !== "" ||
    issuer.username !== "" ||
    issuer.password !== "" ||
    issuer.search !== "" ||
    issuer.hash !== ""
  ) {
    return false;
  }

  const basePath = issuerPath(issuer);
  if (basePath !== "/" && !requestUrl.pathname.startsWith(`${basePath}/`)) {
    return false;
  }

  if (issuer.protocol === "https:") {
    return requestUrl.protocol === "https:";
  }

  return (
    issuer.protocol === "http:" &&
    requestUrl.protocol === "http:" &&
    isPrivateNetworkHost(issuer.hostname)
  );
}

export function isTrustedKeycloakDiscovery(
  value: unknown,
  issuer: URL,
): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const metadata = value as Record<string, unknown>;
  const expectedIssuer = issuer.href.replace(/\/+$/, "");
  if (metadata.issuer !== expectedIssuer) {
    return false;
  }

  for (const [key, endpoint] of Object.entries(metadata)) {
    if (
      (key.endsWith("_endpoint") || key.endsWith("_uri")) &&
      typeof endpoint === "string"
    ) {
      try {
        if (
          !isTrustedKeycloakRequest(
            new URL(endpoint),
            issuer,
          )
        ) {
          return false;
        }
      } catch {
        return false;
      }
    }
  }

  return true;
}

export function createKeycloakFetch(
  issuerValue: string | undefined,
): typeof fetch {
  return async (input, init) => {
    if (!issuerValue) {
      throw new Error("Keycloak OIDC issuer is not configured.");
    }

    const issuer = new URL(issuerValue);
    const requestValue =
      input instanceof Request ? input.url : input.toString();
    const requestUrl = new URL(requestValue);

    if (!isTrustedKeycloakRequest(requestUrl, issuer)) {
      throw new Error("Keycloak request is outside the trusted issuer.");
    }

    const response = await fetch(input, { ...init, redirect: "error" });
    if (
      response.ok &&
      requestUrl.pathname.endsWith("/.well-known/openid-configuration")
    ) {
      let metadata: unknown;
      try {
        metadata = await response.clone().json();
      } catch {
        throw new Error("Keycloak returned invalid OIDC discovery metadata.");
      }

      if (!isTrustedKeycloakDiscovery(metadata, issuer)) {
        throw new Error("Keycloak OIDC metadata does not match the issuer.");
      }
    }

    return response;
  };
}
