import Keycloak from "next-auth/providers/keycloak";
import NextAuth, { customFetch, type DefaultSession } from "next-auth";

import {
  isOwnerEnforcementEnabled,
  ownerForSubject,
  type Owner,
} from "./identity";
import { createKeycloakFetch } from "./transport";

declare module "next-auth" {
  interface Session {
    user?: DefaultSession["user"] & { id?: string };
  }
}

export class AuthenticationRequiredError extends Error {
  constructor() {
    super("Authentication required.");
    this.name = "AuthenticationRequiredError";
  }
}

const configuredOwnerSubject = () => process.env.AUTH_KEYCLOAK_OWNER_SUBJECT;

export function configuredOwner(subject: unknown): Owner | null {
  return ownerForSubject(subject, configuredOwnerSubject());
}

export function ownerEnforcementEnabled(): boolean {
  return isOwnerEnforcementEnabled(process.env.AUTH_ENFORCE_OWNER);
}

export async function requireOwnerWhenEnforced(): Promise<Owner | null> {
  return ownerEnforcementEnabled() ? requireOwner() : null;
}

export function authenticationFailureResponse(error: unknown): Response | null {
  if (!(error instanceof AuthenticationRequiredError)) {
    return null;
  }

  return Response.json(
    { error: "Authentication required." },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Keycloak({
      [customFetch]: createKeycloakFetch(
        process.env.AUTH_KEYCLOAK_ISSUER,
      ),
      checks: ["pkce", "state", "nonce"],
    }),
  ],
  session: {
    strategy: "jwt",
    maxAge: 8 * 60 * 60,
  },
  callbacks: {
    signIn({ account }) {
      return (
        account?.provider === "keycloak" &&
        configuredOwner(account.providerAccountId) !== null
      );
    },
    jwt({ token, account }) {
      if (account) {
        if (
          account.provider !== "keycloak" ||
          !configuredOwner(account.providerAccountId)
        ) {
          return null;
        }

        token.sub = account.providerAccountId;
      }

      if (!configuredOwner(token.sub)) {
        return null;
      }

      return token;
    },
    session({ session, token }) {
      const owner = configuredOwner(token.sub);
      if (session.user) {
        session.user.id = owner?.subject ?? "";
      }
      return session;
    },
    authorized({ auth: session }) {
      return configuredOwner(session?.user?.id) !== null;
    },
  },
});

export async function requireOwner(): Promise<Owner> {
  const session = await auth();
  const owner = configuredOwner(session?.user?.id);

  if (!owner) {
    throw new AuthenticationRequiredError();
  }

  return owner;
}
