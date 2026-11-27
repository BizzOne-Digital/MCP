import { sanitizePermissions } from "@/lib/permissions";

/** Shape sent to the browser for a panel user. Never includes the password hash. */
export function publicUser(doc: {
  _id: unknown;
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  role?: string | null;
  permissions?: unknown;
  createdAt?: Date;
}) {
  const role = doc.role === "user" ? "user" : "admin";
  return {
    id: String(doc._id),
    email: doc.email,
    firstName: doc.firstName ?? "",
    lastName: doc.lastName ?? "",
    role,
    permissions: role === "admin" ? null : sanitizePermissions(doc.permissions),
    createdAt: doc.createdAt,
  };
}
