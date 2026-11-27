// Page / action permissions. Same set as the reference portal's Manage Users screen.
// Safe to import from both server and client code.

export const PERMISSION_KEYS = [
  "dashboard",
  "restaurantList",
  "openRestaurantDashboard",
  "markLocationLive",
  "toggleOrderingStatus",
  "createRestaurant",
  "archiveRestaurant",
  "viewArchived",
  "restoreArchived",
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export type Permissions = Record<PermissionKey, boolean>;

/** Actions that only make sense when Restaurant List access is on. */
export const RESTAURANT_ACTIONS: PermissionKey[] = [
  "openRestaurantDashboard",
  "markLocationLive",
  "toggleOrderingStatus",
  "createRestaurant",
  "archiveRestaurant",
  "viewArchived",
  "restoreArchived",
];

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  dashboard: "Access Dashboard Page",
  restaurantList: "Access Restaurant List Page",
  openRestaurantDashboard: "Open Restaurant Dashboard",
  markLocationLive: "Mark Restaurant as Live",
  toggleOrderingStatus: "Toggle Ordering Status ON/OFF",
  createRestaurant: "Create New Restaurant",
  archiveRestaurant: "Archive Restaurant",
  viewArchived: "View Archived Restaurants",
  restoreArchived: "Restore Archived Restaurants",
};

export function emptyPermissions(): Permissions {
  return Object.fromEntries(PERMISSION_KEYS.map((k) => [k, false])) as Permissions;
}

/** Coerces unknown input into a full permissions object (actions need restaurantList). */
export function sanitizePermissions(input: unknown): Permissions {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out = emptyPermissions();
  for (const k of PERMISSION_KEYS) out[k] = src[k] === true;
  if (!out.restaurantList) {
    for (const k of RESTAURANT_ACTIONS) out[k] = false;
  }
  return out;
}

export type Role = "admin" | "user";

export type SessionUser = {
  email: string;
  role: Role;
  permissions: Permissions;
};

export function can(
  user: Pick<SessionUser, "role" | "permissions"> | null | undefined,
  perm: PermissionKey
): boolean {
  if (!user) return false;
  return user.role === "admin" || user.permissions[perm] === true;
}

/** First page this user may open, used after login and when a page is off-limits. */
export function homePathFor(
  user: Pick<SessionUser, "role" | "permissions"> | null | undefined
): string {
  if (can(user, "dashboard")) return "/dashboard";
  if (can(user, "restaurantList")) return "/restaurants";
  return "/account";
}
