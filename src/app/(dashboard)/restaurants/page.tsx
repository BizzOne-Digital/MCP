"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, ArchiveRestore, Eye, LayoutDashboard, Plus, Search, X } from "lucide-react";
import { CreateRestaurantModal } from "@/components/CreateRestaurantModal";
import { usePrefs } from "@/lib/prefs";
import { useMe } from "@/components/MeContext";

type Site = {
  _id: string;
  name: string;
  slug: string;
  databaseName: string;
  createdAt?: string;
  isActive?: boolean;
  orderingEnabled?: boolean;
  isArchived?: boolean;
  liveDate?: string;
  dashboardUrl?: string;
  storedAdminEmail?: string;
  storedAdminPassword?: string;
  country?: string;
};

type SiteOrder = {
  id: string;
  orderNumber?: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  createdAt: string;
  total: number;
};

// Restaurant admin panel. Override per restaurant (Details > Dashboard URL)
// or globally with NEXT_PUBLIC_MERCHANT_BACKEND_URL.
const DEFAULT_BACKEND_URL =
  process.env.NEXT_PUBLIC_MERCHANT_BACKEND_URL ??
  "https://order.merchant-orders.com/en/backend/manage-restaurant";

function formatDate(value?: string) {
  if (!value) return "—";
  const d = new Date(value);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${String(d.getFullYear()).slice(-2)}, ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function RestaurantsPage() {
  const { money, dateTime } = usePrefs();
  const { can: allow, isAdmin } = useMe();
  const [sites, setSites] = useState<Site[]>([]);
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [detailsId, setDetailsId] = useState("");
  const [notice, setNotice] = useState("");

  const [credEmail, setCredEmail] = useState("");
  const [credPassword, setCredPassword] = useState("");
  const [currentEmail, setCurrentEmail] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState<string | null>(null);
  const [credMsg, setCredMsg] = useState("");
  const [urlDraft, setUrlDraft] = useState("");
  const [urlMsg, setUrlMsg] = useState("");
  const [siteOrders, setSiteOrders] = useState<SiteOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [liveDraft, setLiveDraft] = useState("");
  const [liveMsg, setLiveMsg] = useState("");

  const loadSites = useCallback(async () => {
    const res = await fetch("/api/sites", { credentials: "include" });
    if (res.ok) {
      const data = (await res.json()) as { sites: Site[] };
      setSites(data.sites ?? []);
    }
  }, []);

  useEffect(() => {
    void loadSites();
  }, [loadSites]);

  const loadCreds = useCallback(async (siteId: string) => {
    const res = await fetch(`/api/sites/${siteId}/credentials`, {
      credentials: "include",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      currentEmail?: string;
      currentPassword?: string;
    };
    setCurrentEmail(data.currentEmail ?? null);
    setCurrentPassword(data.currentPassword ?? null);
    if (data.currentEmail) setCredEmail(data.currentEmail);
    return data;
  }, []);

  const loadSiteOrders = useCallback(async (siteId: string) => {
    setOrdersLoading(true);
    try {
      const res = await fetch(`/api/orders?siteId=${siteId}`, {
        credentials: "include",
      });
      if (!res.ok) {
        setSiteOrders([]);
        return;
      }
      const data = (await res.json()) as { orders?: SiteOrder[] };
      setSiteOrders(data.orders ?? []);
    } finally {
      setOrdersLoading(false);
    }
  }, []);

  const detailsSite = sites.find((s) => s._id === detailsId);

  useEffect(() => {
    if (!detailsId) {
      setSiteOrders([]);
      return;
    }
    setCredMsg("");
    setCredPassword("");
    setCurrentEmail(null);
    setCurrentPassword(null);
    void loadCreds(detailsId);
    void loadSiteOrders(detailsId);
  }, [detailsId, loadCreds, loadSiteOrders]);

  useEffect(() => {
    setLiveDraft(detailsSite?.liveDate ? detailsSite.liveDate.slice(0, 10) : new Date().toISOString().slice(0, 10));
    setLiveMsg("");
  }, [detailsSite?.liveDate, detailsId]);

  useEffect(() => {
    setUrlDraft(detailsSite?.dashboardUrl ?? "");
    setUrlMsg("");
  }, [detailsSite?.dashboardUrl, detailsId]);

  useEffect(() => {
    const refresh = () => {
      if (detailsId) void loadSiteOrders(detailsId);
    };
    window.addEventListener("mcp:orders-updated", refresh);
    return () => window.removeEventListener("mcp:orders-updated", refresh);
  }, [detailsId, loadSiteOrders]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return sites.filter(
      (s) =>
        Boolean(s.isArchived) === showArchived &&
        (s.name.toLowerCase().includes(q) ||
          s.slug.includes(q) ||
          (s.storedAdminEmail ?? "").toLowerCase().includes(q) ||
          s._id.includes(q))
    );
  }, [sites, search, showArchived]);

  async function patchSite(id: string, body: Record<string, unknown>) {
    const res = await fetch(`/api/sites/${id}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    await loadSites();
    return res.ok;
  }

  async function toggleOrdering(site: Site) {
    await patchSite(site._id, { orderingEnabled: site.orderingEnabled === false });
  }

  async function toggleArchive(site: Site) {
    const archiving = !site.isArchived;
    if (archiving && !window.confirm(`Archive "${site.name}"? You can restore it from View Archived.`)) {
      return;
    }
    await patchSite(site._id, { isArchived: archiving });
    if (detailsId === site._id) setDetailsId("");
  }

  // Opens the restaurant's own admin panel in a new tab. The tab is opened
  // synchronously (so popup blockers allow it), then the admin password is
  // copied so it can be pasted on the login screen.
  async function openDashboard(site: Site) {
    const url = site.dashboardUrl || DEFAULT_BACKEND_URL;
    window.open(url, "_blank", "noopener,noreferrer");
    setNotice("");
    const creds = await loadCreds(site._id);
    if (!creds?.currentEmail) {
      setNotice(`Opened ${site.name}. No admin login is saved for this restaurant yet.`);
      return;
    }
    let copied = false;
    if (creds.currentPassword) {
      try {
        await navigator.clipboard.writeText(creds.currentPassword);
        copied = true;
      } catch {
        copied = false;
      }
    }
    setNotice(
      `Opened ${site.name} dashboard. Login: ${creds.currentEmail}${
        copied ? " (password copied to clipboard)" : creds.currentPassword ? "" : " (no password saved)"
      }`
    );
  }

  async function updateCreds(e: React.FormEvent) {
    e.preventDefault();
    if (!detailsId) return;
    setCredMsg("");
    const res = await fetch(`/api/sites/${detailsId}/credentials`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: credEmail, password: credPassword }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setCredMsg(data.error ?? "Update failed");
      return;
    }
    setCurrentEmail(credEmail);
    setCurrentPassword(credPassword);
    setCredPassword("");
    setCredMsg("Credentials updated.");
    await loadSites();
  }

  async function markLive(clear: boolean) {
    if (!detailsId) return;
    const ok = await patchSite(detailsId, { liveDate: clear ? "" : liveDraft });
    setLiveMsg(ok ? (clear ? "Marked as not live." : "Marked as live.") : "Could not update live status.");
  }

  async function saveUrl() {
    if (!detailsId) return;
    const ok = await patchSite(detailsId, { dashboardUrl: urlDraft.trim() });
    setUrlMsg(ok ? "Saved." : "Enter a valid URL (https://...).");
  }

  const btn =
    "inline-flex items-center gap-1.5 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50";

  return (
    <div className="p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold">Manage Restaurants</h1>
        <p className="mt-1 text-sm text-[var(--mo-muted)]">
          Efficiently oversee and manage operations for all linked franchise locations.
        </p>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[280px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Username, Restaurant, Email Address"
            className="w-full rounded-lg border border-gray-200 bg-white py-2.5 pl-10 pr-3 text-sm"
          />
        </div>
        {allow("viewArchived") ? (
        <button
          type="button"
          onClick={() => setShowArchived((v) => !v)}
          className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-600"
        >
          <Archive className="h-4 w-4" />
          {showArchived ? "View Active" : "View Archived"}
        </button>
        ) : null}
        {allow("createRestaurant") ? (
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--mo-teal)] px-4 py-2.5 text-sm font-medium text-gray-800"
        >
          <Plus className="h-4 w-4" />
          Create New Restaurant
        </button>
        ) : null}
      </div>

      {notice ? (
        <div className="mb-4 flex items-start justify-between gap-3 rounded-lg bg-teal-50 px-4 py-3 text-sm text-teal-900">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss">
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-[var(--mo-border)] bg-white shadow-sm">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="bg-gray-50 text-xs uppercase text-gray-500">
            <tr>
              <th className="px-4 py-3">Restaurant name</th>
              <th className="px-4 py-3">Date created</th>
              <th className="px-4 py-3">Plan</th>
              <th className="px-4 py-3">Billing status</th>
              <th className="px-4 py-3">Ordering status</th>
              <th className="px-4 py-3 text-center">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-6 py-10 text-center text-gray-500">
                  {showArchived ? "No archived restaurants." : "No restaurants found."}
                </td>
              </tr>
            ) : null}
            {filtered.map((s) => (
              <tr
                key={s._id}
                onClick={() => setDetailsId(s._id)}
                className="cursor-pointer border-t border-gray-100 hover:bg-gray-50"
              >
                <td className="px-4 py-3">
                  <p className="font-medium">{s.name}</p>
                  <p className="text-xs text-gray-500">
                    ID: {s._id.slice(-8)}
                    {s.liveDate ? <span className="ml-2 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">LIVE</span> : null}
                  </p>
                </td>
                <td className="px-4 py-3 text-gray-600">{formatDate(s.createdAt)}</td>
                <td className="px-4 py-3">
                  <span className="rounded bg-gray-100 px-2 py-0.5 text-xs">FREE</span>
                </td>
                <td className="px-4 py-3">
                  <span className="rounded border border-red-200 bg-red-50 px-2 py-0.5 text-xs text-red-600">
                    ● Inactive
                  </span>
                </td>
                <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    aria-label="Toggle ordering"
                    disabled={!allow("toggleOrderingStatus")}
                    title={allow("toggleOrderingStatus") ? undefined : "You do not have permission"}
                    onClick={() => void toggleOrdering(s)}
                    className={`h-6 w-11 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      s.orderingEnabled !== false ? "bg-[var(--mo-teal)]" : "bg-gray-300"
                    }`}
                  >
                    <span
                      className={`block h-5 w-5 translate-x-0.5 rounded-full bg-white shadow transition ${
                        s.orderingEnabled !== false ? "translate-x-5" : ""
                      }`}
                    />
                  </button>
                </td>
                <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-center gap-2">
                    {allow("openRestaurantDashboard") ? (
                    <button
                      type="button"
                      onClick={() => void openDashboard(s)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[var(--mo-teal)] px-3 py-1.5 text-xs font-medium text-gray-800"
                    >
                      <LayoutDashboard className="h-3.5 w-3.5" />
                      Dashboard
                    </button>
                    ) : null}
                    <button type="button" onClick={() => setDetailsId(s._id)} className={btn}>
                      <Eye className="h-3.5 w-3.5" />
                      Details
                    </button>
                    {(s.isArchived ? allow("restoreArchived") : allow("archiveRestaurant")) ? (
                    <button type="button" onClick={() => void toggleArchive(s)} className={btn}>
                      {s.isArchived ? (
                        <ArchiveRestore className="h-3.5 w-3.5" />
                      ) : (
                        <Archive className="h-3.5 w-3.5" />
                      )}
                      {s.isArchived ? "Restore" : "Archive"}
                    </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t px-4 py-3 text-xs text-gray-500">
          Showing {filtered.length} of {sites.length} records
        </p>
      </div>

      {detailsSite ? (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/30"
          onClick={() => setDetailsId("")}
        >
          <aside
            className="h-full w-full max-w-3xl overflow-y-auto bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">{detailsSite.name}</h2>
                <p className="text-xs text-gray-500">
                  ID: {detailsSite._id.slice(-8)} · Database: {detailsSite.databaseName}
                  {detailsSite.country ? ` · ${detailsSite.country}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {allow("openRestaurantDashboard") ? (
                <button
                  type="button"
                  onClick={() => void openDashboard(detailsSite)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[var(--mo-teal)] px-3 py-1.5 text-xs font-medium text-gray-800"
                >
                  <LayoutDashboard className="h-3.5 w-3.5" />
                  Dashboard
                </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setDetailsId("")}
                  aria-label="Close"
                  className="rounded-md p-1.5 hover:bg-gray-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {allow("markLocationLive") ? (
              <section className="mb-5 rounded-lg border border-gray-200 p-4">
                <h3 className="text-sm font-medium">Go live</h3>
                <p className="mt-1 text-xs text-gray-500">
                  {detailsSite.liveDate
                    ? `Live since ${new Date(detailsSite.liveDate).toLocaleDateString()}`
                    : "This restaurant is not marked as live yet."}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    value={liveDraft}
                    onChange={(e) => setLiveDraft(e.target.value)}
                    className="rounded-lg border border-gray-200 px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => void markLive(false)}
                    disabled={!liveDraft}
                    className="rounded-lg bg-[var(--mo-teal)] px-4 py-2 text-sm font-medium text-gray-800 disabled:opacity-50"
                  >
                    {detailsSite.liveDate ? "Update live date" : "Mark as live"}
                  </button>
                  {detailsSite.liveDate ? (
                    <button
                      type="button"
                      onClick={() => void markLive(true)}
                      className="rounded-lg border border-gray-200 px-4 py-2 text-sm"
                    >
                      Mark as not live
                    </button>
                  ) : null}
                </div>
                {liveMsg ? <p className="mt-2 text-xs text-gray-500">{liveMsg}</p> : null}
              </section>
            ) : null}

            {isAdmin ? (
            <div className="grid gap-5 md:grid-cols-2">
              <section className="rounded-lg border border-gray-200 p-4">
                <h3 className="text-sm font-medium">Admin login</h3>
                <div className="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600">
                  <p>Current email: {currentEmail ?? "—"}</p>
                  <p className="mt-1">Current password: {currentPassword ?? "—"}</p>
                </div>
                <form onSubmit={updateCreds} className="mt-3 space-y-3 text-sm">
                  <input
                    type="email"
                    value={credEmail}
                    onChange={(e) => setCredEmail(e.target.value)}
                    placeholder="New admin email"
                    className="w-full rounded-lg border border-gray-200 px-3 py-2"
                    required
                  />
                  <input
                    type="password"
                    value={credPassword}
                    onChange={(e) => setCredPassword(e.target.value)}
                    placeholder="New admin password"
                    className="w-full rounded-lg border border-gray-200 px-3 py-2"
                    minLength={6}
                    required
                  />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-[var(--mo-teal)] py-2 font-medium text-gray-800"
                  >
                    Update credentials
                  </button>
                  {credMsg ? <p className="text-gray-500">{credMsg}</p> : null}
                </form>
              </section>

              <section className="rounded-lg border border-gray-200 p-4">
                <h3 className="text-sm font-medium">Dashboard URL</h3>
                <p className="mt-1 text-xs text-gray-500">
                  Where the Dashboard button opens for this restaurant. Leave empty to use the
                  default admin panel.
                </p>
                <input
                  value={urlDraft}
                  onChange={(e) => setUrlDraft(e.target.value)}
                  placeholder={DEFAULT_BACKEND_URL}
                  className="mt-3 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() => void saveUrl()}
                  className="mt-3 w-full rounded-lg border border-gray-200 py-2 text-sm font-medium"
                >
                  Save URL
                </button>
                {urlMsg ? <p className="mt-2 text-xs text-gray-500">{urlMsg}</p> : null}
              </section>
            </div>
            ) : null}

            <section className="mt-5 overflow-hidden rounded-lg border border-gray-200">
              <div className="flex items-center justify-between border-b px-4 py-3">
                <div>
                  <h3 className="text-sm font-medium">Paid orders</h3>
                  <p className="text-xs text-gray-500">Only paid orders for this restaurant</p>
                </div>
                <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-700">
                  {ordersLoading ? "Loading…" : `${siteOrders.length} orders`}
                </span>
              </div>
              <div className="max-h-[360px] overflow-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="sticky top-0 bg-gray-50 text-xs uppercase text-gray-500">
                    <tr>
                      <th className="px-4 py-2">Order #</th>
                      <th className="px-3 py-2">Customer</th>
                      <th className="px-3 py-2">Phone</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!ordersLoading && siteOrders.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-6 py-8 text-center text-gray-500">
                          No paid orders for this restaurant yet.
                        </td>
                      </tr>
                    ) : (
                      siteOrders.map((o) => (
                        <tr key={o.id} className="border-t border-gray-100">
                          <td className="whitespace-nowrap px-4 py-2">
                            {o.orderNumber ?? o.id.slice(-8)}
                          </td>
                          <td className="px-3 py-2">{o.customerName ?? "—"}</td>
                          <td className="whitespace-nowrap px-3 py-2">{o.customerPhone ?? "—"}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-gray-600">
                            {dateTime(o.createdAt)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 font-medium">
                            {money(o.total)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </aside>
        </div>
      ) : null}

      <CreateRestaurantModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={() => void loadSites()}
      />
    </div>
  );
}
