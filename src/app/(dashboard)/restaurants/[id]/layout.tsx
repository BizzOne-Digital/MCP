"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, LogOut, Menu as MenuIcon, ShoppingBag, User, UtensilsCrossed } from "lucide-react";
import { useMe } from "@/components/MeContext";

type SiteInfo = { _id: string; name: string; orderingEnabled: boolean; isArchived: boolean };

/**
 * Full-screen dashboard for ONE restaurant (dark sidebar + header, like the
 * restaurant admin panel), shown when "Dashboard" is clicked in the Restaurant List.
 */
export default function RestaurantLayout({ children }: { children: React.ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const pathname = usePathname();
  const { me } = useMe();
  const [open, setOpen] = useState(true);
  const [site, setSite] = useState<SiteInfo | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    void fetch(`/api/sites/${id}`, { credentials: "include" })
      .then(async (r) => {
        if (!r.ok) {
          setMissing(true);
          return;
        }
        setSite(((await r.json()) as { site: SiteInfo }).site);
      })
      .catch(() => setMissing(true));
  }, [id]);

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    window.location.href = "/login";
  }

  const links = [
    { href: `/restaurants/${id}`, label: "Menu", icon: UtensilsCrossed, active: pathname === `/restaurants/${id}` },
    { href: `/restaurants/${id}/orders`, label: "Orders", icon: ShoppingBag, active: pathname.endsWith("/orders") },
  ];

  return (
    <div className="flex min-h-screen bg-[#f4f5f7]">
      {open ? (
        <aside className="flex w-64 shrink-0 flex-col bg-[#2c3446] text-[#cfd4de]">
          <Link
            href="/restaurants"
            className="flex items-center gap-2 border-b border-white/10 px-5 py-4 text-sm text-white/70 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Restaurant List
          </Link>
          <div className="border-b border-white/10 px-5 py-4">
            <p className="text-[11px] uppercase tracking-wider text-white/40">Restaurant</p>
            <p className="mt-1 truncate text-base font-semibold text-white">
              {site?.name ?? (missing ? "Not found" : "Loading…")}
            </p>
          </div>
          <nav className="mt-2 flex-1">
            {links.map((l) => {
              const Icon = l.icon;
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  className={`flex items-center gap-4 px-6 py-3.5 text-[15px] ${
                    l.active ? "bg-white/10 text-white" : "hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  {l.label}
                </Link>
              );
            })}
          </nav>
        </aside>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between border-b border-gray-200 bg-white px-5">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-label="Toggle sidebar"
            className="rounded p-2 hover:bg-gray-100"
          >
            <MenuIcon className="h-6 w-6 text-gray-800" />
          </button>
          <div className="flex items-center gap-4 text-gray-800">
            {me?.email ? <span className="hidden text-sm text-gray-500 sm:block">{me.email}</span> : null}
            <User className="h-6 w-6" />
            <button type="button" onClick={() => void signOut()} aria-label="Sign out" className="rounded p-2 hover:bg-gray-100">
              <LogOut className="h-6 w-6" />
            </button>
          </div>
        </header>
        <main className="min-w-0 flex-1">{missing ? <p className="p-8 text-gray-600">Restaurant not found.</p> : children}</main>
      </div>
    </div>
  );
}
