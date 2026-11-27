import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { can, type PermissionKey, type SessionUser } from "@/lib/permissions";

type GuardResult =
  | { user: SessionUser; error?: undefined }
  | { user?: undefined; error: NextResponse };

/**
 * Server-side permission check for API routes.
 *   const g = await guard("createRestaurant"); if (g.error) return g.error;
 * Pass "admin" for admin-only endpoints, several keys for "any of these",
 * or nothing to just require a signed-in user.
 */
export async function guard(
  ...perms: (PermissionKey | "admin")[]
): Promise<GuardResult> {
  const user = await getSessionUser();
  if (!user) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (perms.length === 0) return { user };

  const allowed = perms.some((p) => (p === "admin" ? user.role === "admin" : can(user, p)));
  if (!allowed) {
    return {
      error: NextResponse.json(
        { error: "You do not have permission to do this." },
        { status: 403 }
      ),
    };
  }
  return { user };
}
