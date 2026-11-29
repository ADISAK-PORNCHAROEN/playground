"use server";

import { signOut } from "@/server/auth";

export async function signOutFromWorkbench(): Promise<void> {
  await signOut({ redirectTo: "/" });
}
