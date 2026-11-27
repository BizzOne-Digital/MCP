import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { env } from "@/lib/env";
import { connectMongoose } from "@/lib/mongodb";
import { getMcpAdminModel } from "@/models/mcp-admin";
import {
  emptyPermissions,
  sanitizePermissions,
  type SessionUser,
} from "@/lib/permissions";

const COOKIE_NAME = "mcp_session";
const MAX_AGE = 60 * 60 * 24 * 7;
export const FALLBACK_ADMIN_EMAIL = "admin@mcp.local";

function secretKey() {
  return new TextEncoder().encode(env.authSecret());
}

export async function createSessionToken(email: string): Promise<string> {
  return new SignJWT({ role: "mcp_admin", email })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secretKey());
}

export async function verifySessionToken(token: string): Promise<boolean> {
  try {
    await jwtVerify(token, secretKey());
    return true;
  } catch {
    return false;
  }
}

export async function setSessionCookie(token: string) {
  const store = await cookies();
  store.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

export async function isAuthenticated(): Promise<boolean> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (!token) return false;
  return verifySessionToken(token);
}

/**
 * The signed-in user with permissions read fresh from the database, so changing
 * or removing a user takes effect on their next request. Returns null when the
 * session is missing/invalid or the user no longer exists.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (!token) return null;

  let email: string | undefined;
  try {
    const { payload } = await jwtVerify(token, secretKey());
    email = typeof payload.email === "string" ? payload.email : undefined;
  } catch {
    return null;
  }

  // Sessions issued before per-user accounts existed carry no email; they were
  // all full-access admin sessions.
  if (!email) {
    return { email: FALLBACK_ADMIN_EMAIL, role: "admin", permissions: emptyPermissions() };
  }

  await connectMongoose();
  const doc = await getMcpAdminModel().findOne({ email: email.toLowerCase() }).lean();
  if (!doc) {
    if (email.toLowerCase() === FALLBACK_ADMIN_EMAIL) {
      return { email, role: "admin", permissions: emptyPermissions() };
    }
    return null;
  }

  const role = doc.role === "user" ? "user" : "admin";
  return {
    email: doc.email,
    role,
    permissions: role === "admin" ? emptyPermissions() : sanitizePermissions(doc.permissions),
  };
}

export { COOKIE_NAME };
