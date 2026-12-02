"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BarChart3, LogOut, Store, User, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { BrandLogo } from "@/components/BrandLogo";
import { PaidOrderNotifier } from "@/components/PaidOrderNotifier";
import { MeContext, type Me } from "@/components/MeContext";
import { can, homePathFor, type PermissionKey } from "@/lib/permissions";

type NavItem = {
  href: string;
  label: string;
  icon: typeof BarChart3;
  perm?: PermissionKey;
  adminOnly?: boolean;
};

const nav: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: BarChart3, perm: "dashboard" },
  { href: "/restaurants", label: "Restaurant List", icon: Store, perm: "restaurantList" },
  { href: "/users", label: "Manage Users", icon: Users, adminOnly: true },
];

function allowed(me: Me, item: NavItem) {
  if (item.adminOnly) return me.role === "admin";
  return item.perm ? can(me, item.perm) : true;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    void fetch("/api/account", { credentials: "include" })
      .then(async (r) => {
        if (r.status === 401) {
          window.location.href = "/login";
          return;
        }
        setMe((await r.json()) as Me);
      })
      .catch(() => undefined);
  }, []);

  // A restaurant's own dashboard (/restaurants/<id>/...) gets its own full-screen layout.
  const inRestaurant = /^\/restaurants\/[^/]+/.test(pathname);

  // Send people away from pages they have no permission for.
  useEffect(() => {
    if (!me) return;
    if (inRestaurant) {
      if (!can(me, "openRestaurantDashboard")) router.replace(homePathFor(me));
      return;
    }
    const current = nav.find((n) => pathname.startsWith(n.href));
    if (current && !allowed(me, current)) router.replace(homePathFor(me));
  }, [me, pathname, router, inRestaurant]);

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    // Full reload so no data from this session stays in memory.
    window.location.href = "/login";
  }

  const current = nav.find((n) => pathname.startsWith(n.href));
  const blocked = inRestaurant
    ? !!me && !can(me, "openRestaurantDashboard")
    : !!me && !!current && !allowed(me, current);

  if (inRestaurant) {
    return (
      <>
        <PaidOrderNotifier />
        {me && !blocked ? (
          <MeContext.Provider value={me}>{children}</MeContext.Provider>
        ) : null}
      </>
    );
  }

  return (
    <div className="flex min-h-screen">
      <PaidOrderNotifier />
      <aside className="flex w-56 flex-col bg-[var(--mo-sidebar)] text-white">
        <div className="p-5">
          <BrandLogo />
        </div>
        <nav className="mt-4 flex-1 space-y-1 px-3">
          {me
            ? nav
                .filter((item) => allowed(me, item))
                .map((item) => {
                  const active = pathname.startsWith(item.href);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm ${
                        active
                          ? "bg-[var(--mo-sidebar-hover)] font-medium"
                          : "text-white/80 hover:bg-white/10"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </Link>
                  );
                })
            : null}
        </nav>
        <div className="border-t border-white/10 p-3">
          <Link
            href="/account"
            className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm ${
              pathname === "/account"
                ? "bg-[var(--mo-sidebar-hover)] font-medium"
                : "text-white/80 hover:bg-white/10"
            }`}
          >
            <User className="h-4 w-4" />
            My Account
          </Link>
          {me?.email ? (
            <p className="mt-2 truncate px-3 text-xs text-white/45">{me.email}</p>
          ) : null}
          <button
            type="button"
            onClick={() => void signOut()}
            className="mt-2 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-white/70 hover:bg-white/10"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </aside>
      <div className="min-w-0 flex-1 overflow-auto">
        {me && !blocked ? (
          <MeContext.Provider value={me}>{children}</MeContext.Provider>
        ) : null}
      </div>
    </div>
  );
}
