"use client";

import { createContext, useContext } from "react";
import { can, type PermissionKey, type SessionUser } from "@/lib/permissions";

export type Me = SessionUser & { firstName: string; lastName: string };

export const MeContext = createContext<Me | null>(null);

/** Signed-in user + a `can()` helper. Only valid inside the dashboard shell. */
export function useMe() {
  const me = useContext(MeContext);
  return {
    me,
    isAdmin: me?.role === "admin",
    can: (perm: PermissionKey) => can(me, perm),
  };
}
