"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import {
  ChevronRight,
  Copy,
  Info,
  Landmark,
  List,
  Plus,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import type { MenuCategory, MenuItem, OptionGroup } from "@/lib/menu/adapter";
import { OptionGroupsEditor } from "@/components/menu/OptionGroupsEditor";
import { useMe } from "@/components/MeContext";
import { usePrefs } from "@/lib/prefs";

type Features = {
  description: boolean;
  image: boolean;
  availability: boolean;
  categoryActive: boolean;
  categoryDescription: boolean;
  categorySort: boolean;
  optionGroups: boolean;
  categoryFromItems: boolean;
};

type MenuData = {
  site: { id: string; name: string };
  supported: boolean;
  reason: string | null;
  categories: MenuCategory[];
  items: MenuItem[];
  features: Features | null;
};

type SiteRow = { _id: string; name: string; isArchived?: boolean };

type CopyOutcome =
  | { siteId: string; siteName: string; ok: true; categoryCreated: boolean; itemsCreated: number; itemsSkipped: number }
  | { siteId: string; siteName: string; ok: false; error: string };

const TEAL = "text-[#1a9e88]";
const input = "mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm";
const lbl = "text-xs font-semibold uppercase tracking-wide text-gray-500";

function Switch({
  on,
  onChange,
  disabled,
  label,
}: {
  on: boolean;
  onChange: () => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative h-8 w-14 shrink-0 rounded-full shadow-inner transition disabled:cursor-not-allowed disabled:opacity-50 ${
        on ? "bg-[#0a7d0a]" : "bg-[#f28b8b]"
      }`}
    >
      <span
        className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? "left-7" : "left-1"}`}
      />
    </button>
  );
}

function IconBtn({
  label,
  onClick,
  children,
  danger,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`rounded p-1.5 hover:bg-gray-100 ${danger ? "text-[#1a9e88] hover:text-red-600" : "text-[#1a9e88]"}`}
    >
      {children}
    </button>
  );
}

function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 px-4 py-8">
      <div className={`my-auto w-full ${wide ? "max-w-2xl" : "max-w-md"} rounded-xl bg-white p-6 shadow-xl`}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close">
            <X className="h-5 w-5 text-gray-400" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function RestaurantMenuPage() {
  const { id } = useParams<{ id: string }>();
  const { money } = usePrefs();
  const { can } = useMe();
  const [data, setData] = useState<MenuData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [selectedCat, setSelectedCat] = useState("");
  const [ordering, setOrdering] = useState<boolean | null>(null);

  const [catModal, setCatModal] = useState<null | { cat?: MenuCategory }>(null);
  const [itemModal, setItemModal] = useState<null | { item?: MenuItem }>(null);
  const [confirm, setConfirm] = useState<null | { kind: "category" | "item"; id: string; name: string }>(null);
  const [copyCat, setCopyCat] = useState<MenuCategory | null>(null);
  const [preview, setPreview] = useState(false);
  // Restaurants that keep categories only on their items: a new category lives here until its first item is saved.
  const [pending, setPending] = useState<{ id: string; name: string }[]>([]);
  const pendingIds = useRef<Set<string>>(new Set());
  useEffect(() => {
    pendingIds.current = new Set(pending.map((p) => p.id));
  }, [pending]);

  const flash = useCallback((kind: "ok" | "err", text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast(null), 5000);
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/sites/${id}/menu`, { credentials: "include" });
      const json = (await res.json()) as MenuData & { error?: string };
      if (!res.ok) {
        setLoadError(json.error ?? "Could not load the menu.");
        return;
      }
      setData(json);
      setLoadError("");
      setSelectedCat((cur) =>
        json.categories.some((c) => c.id === cur) || pendingIds.current.has(cur) ? cur : (json.categories[0]?.id ?? "")
      );
      setPending((cur) => cur.filter((p) => !json.categories.some((c) => c.id === p.id)));
    } catch {
      setLoadError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void fetch(`/api/sites/${id}`, { credentials: "include" })
      .then((r) => r.json())
      .then((d: { site?: { orderingEnabled: boolean } }) => setOrdering(d.site?.orderingEnabled ?? null))
      .catch(() => undefined);
  }, [id]);

  async function call(method: string, path: string, body?: unknown): Promise<boolean> {
    try {
      const res = await fetch(path, {
        method,
        credentials: "include",
        headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        flash("err", j.error ?? "Something went wrong.");
        return false;
      }
      return true;
    } catch {
      flash("err", "Could not reach the server.");
      return false;
    }
  }

  async function toggleOrdering() {
    const next = !(ordering ?? true);
    const ok = await call("PATCH", `/api/sites/${id}`, { orderingEnabled: next });
    if (ok) setOrdering(next);
  }

  const categories = useMemo(() => {
    const saved = data?.categories ?? [];
    const extra: MenuCategory[] = pending
      .filter((p) => !saved.some((c) => c.id === p.id))
      .map((p, i) => ({ id: p.id, name: p.name, description: "", sortOrder: 1_000_000 + i, isActive: true, itemCount: 0 }));
    return [...saved, ...extra];
  }, [data, pending]);
  const isPending = (cid: string) => pending.some((p) => p.id === cid) && !(data?.categories ?? []).some((c) => c.id === cid);
  const items = useMemo(() => data?.items ?? [], [data]);
  const features = data?.features;
  const currentCat = categories.find((c) => c.id === selectedCat);
  const catItems = useMemo(() => items.filter((i) => i.categoryId === selectedCat), [items, selectedCat]);

  async function toggleCategory(c: MenuCategory) {
    if (await call("PATCH", `/api/sites/${id}/menu/categories/${c.id}`, { isActive: !c.isActive })) await load();
  }
  async function toggleItem(i: MenuItem) {
    if (await call("PATCH", `/api/sites/${id}/menu/items/${i.id}`, { isAvailable: !i.isAvailable })) await load();
  }
  async function doDelete() {
    if (!confirm) return;
    if (confirm.kind === "category" && isPending(confirm.id)) {
      setPending((cur) => cur.filter((p) => p.id !== confirm.id));
      if (selectedCat === confirm.id) setSelectedCat(data?.categories[0]?.id ?? "");
      setConfirm(null);
      flash("ok", "Category removed.");
      return;
    }
    const path = `/api/sites/${id}/menu/${confirm.kind === "category" ? "categories" : "items"}/${confirm.id}`;
    const ok = await call("DELETE", path);
    setConfirm(null);
    if (ok) {
      flash("ok", `${confirm.kind === "category" ? "Category" : "Item"} deleted.`);
      await load();
    }
  }

  if (loading) return <p className="p-8 text-gray-500">Loading menu…</p>;
  if (loadError) return <p className="p-8 text-red-600">{loadError}</p>;
  if (!data) return null;

  return (
    <div className="p-4 pb-28 md:p-8">
      {toast ? (
        <div
          className={`fixed right-6 top-20 z-[60] max-w-sm rounded-lg px-4 py-3 text-sm shadow-lg ${
            toast.kind === "ok" ? "bg-[#0a7d0a] text-white" : "bg-red-600 text-white"
          }`}
        >
          {toast.text}
        </div>
      ) : null}

      {!data.supported ? (
        <div className="max-w-3xl rounded-xl border border-amber-300 bg-amber-50 p-6">
          <h2 className="text-lg font-semibold text-amber-900">Menu editing isn&apos;t available for this restaurant yet</h2>
          <p className="mt-2 text-sm text-amber-900">{data.reason}</p>
          <p className="mt-2 text-sm text-amber-800">
            Nothing has been changed. This restaurant uses a different menu structure than the supported one, so
            it needs its own connector before it can be edited from here.
          </p>
        </div>
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(280px,380px)_minmax(420px,1fr)_minmax(420px,1fr)]">
          {/* STORE */}
          <section className="overflow-hidden rounded-md border border-gray-200 bg-white">
            <div className="flex items-center justify-between bg-[#f4f5f7] px-5 py-4">
              <div className="flex items-center gap-3 text-lg text-gray-800">
                <Landmark className="h-6 w-6" /> STORE
              </div>
            </div>
            <div className="border-b px-5 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
              <div className="flex justify-between">
                <span>Store</span>
                <span>Ordering</span>
              </div>
            </div>
            <div className="flex items-center justify-between px-5 py-4">
              <span className="inline-flex max-w-[220px] items-center gap-2 truncate rounded bg-[#1a9e88] px-4 py-2.5 text-base font-medium text-white">
                <span className="truncate">{data.site.name}</span>
                <ChevronRight className="h-4 w-4 shrink-0" />
              </span>
              <Switch
                on={ordering ?? true}
                onChange={() => void toggleOrdering()}
                disabled={!can("toggleOrderingStatus") || ordering === null}
                label="Ordering"
              />
            </div>
            <p className="px-5 pb-4 text-xs text-gray-500">Click a category on the right to manage its items.</p>
          </section>

          {/* CATEGORIES */}
          <section className="overflow-hidden rounded-md border border-gray-200 bg-white">
            <div className="flex items-center justify-between gap-3 bg-[#f4f5f7] px-5 py-4">
              <div className="min-w-0 text-lg uppercase text-gray-800">
                <span className="truncate">{data.site.name}</span> &gt; Category
              </div>
              <button
                type="button"
                onClick={() => setCatModal({})}
                className="shrink-0 rounded bg-[#343f52] px-5 py-2.5 text-center text-base font-medium leading-tight text-white hover:bg-[#2c3446]"
              >
                ADD
                <br />
                CATEGORY
              </button>
            </div>
            <div className="flex items-center justify-between border-b px-5 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
              <span className="inline-flex items-center gap-1">
                Menu <Info className="h-3.5 w-3.5 text-[#1a9e88]" />
              </span>
              <span>Options</span>
            </div>
            {categories.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-gray-500">No categories yet. Click Add Category.</p>
            ) : null}
            {categories.map((c) => (
              <div
                key={c.id}
                className={`flex items-center justify-between gap-2 border-b border-gray-100 px-5 py-3 ${
                  c.id === selectedCat ? "bg-[#1a9e88]/5" : ""
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedCat(c.id)}
                  className={`flex min-w-0 max-w-[55%] items-center gap-2 rounded border bg-white px-4 py-2.5 text-left text-base ${TEAL} ${
                    c.id === selectedCat ? "border-[#1a9e88]" : "border-gray-300"
                  }`}
                >
                  <span className="truncate">{c.name}</span>
                  <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">{c.itemCount}</span>
                  <ChevronRight className="h-4 w-4 shrink-0" />
                </button>
                <div className="flex items-center gap-1">
                  {features?.categoryActive ? (
                    <Switch on={c.isActive} onChange={() => void toggleCategory(c)} label={`Show ${c.name}`} />
                  ) : null}
                  {isPending(c.id) ? null : (
                    <IconBtn label="Edit category" onClick={() => setCatModal({ cat: c })}>
                      <Settings className="h-5 w-5" />
                    </IconBtn>
                  )}
                  <IconBtn label="View items" onClick={() => setSelectedCat(c.id)}>
                    <List className="h-5 w-5" />
                  </IconBtn>
                  {isPending(c.id) ? null : (
                    <IconBtn label="Copy to other restaurants" onClick={() => setCopyCat(c)}>
                      <Copy className="h-5 w-5" />
                    </IconBtn>
                  )}
                  <IconBtn label="Delete category" danger onClick={() => setConfirm({ kind: "category", id: c.id, name: c.name })}>
                    <Trash2 className="h-5 w-5" />
                  </IconBtn>
                </div>
              </div>
            ))}
          </section>

          {/* ITEMS */}
          <section className="overflow-hidden rounded-md border border-gray-200 bg-white">
            <div className="flex items-center justify-between gap-3 bg-[#f4f5f7] px-5 py-4">
              <div className="min-w-0 text-lg uppercase text-gray-800">
                <span className="truncate">{currentCat?.name ?? "Select a category"}</span> &gt; Items
              </div>
              <button
                type="button"
                disabled={!currentCat}
                onClick={() => setItemModal({})}
                className="shrink-0 rounded bg-[#343f52] px-5 py-2.5 text-center text-base font-medium leading-tight text-white hover:bg-[#2c3446] disabled:opacity-40"
              >
                ADD
                <br />
                ITEM
              </button>
            </div>
            <div className="flex items-center justify-between border-b px-5 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
              <span>Item</span>
              <span>Options</span>
            </div>
            {currentCat && catItems.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-gray-500">No items in this category yet.</p>
            ) : null}
            {!currentCat ? <p className="px-5 py-8 text-center text-sm text-gray-500">Choose a category.</p> : null}
            {currentCat && isPending(currentCat.id) ? (
              <p className="px-5 pb-3 text-center text-xs text-amber-700">
                This category is saved when you add its first item.
              </p>
            ) : null}
            {catItems.map((i) => (
              <div key={i.id} className="flex items-center justify-between gap-2 border-b border-gray-100 px-5 py-3">
                <div className="min-w-0">
                  <p className={`truncate text-base ${TEAL}`}>{i.name}</p>
                  <p className="text-sm text-gray-500">
                    {money(i.price)}
                    {i.optionGroups && i.optionGroups.length > 0 ? ` · ${i.optionGroups.length} option group${i.optionGroups.length === 1 ? "" : "s"}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  {features?.availability ? (
                    <Switch on={i.isAvailable} onChange={() => void toggleItem(i)} label={`Available: ${i.name}`} />
                  ) : null}
                  <IconBtn label="Edit item" onClick={() => setItemModal({ item: i })}>
                    <Settings className="h-5 w-5" />
                  </IconBtn>
                  <IconBtn label="Delete item" danger onClick={() => setConfirm({ kind: "item", id: i.id, name: i.name })}>
                    <Trash2 className="h-5 w-5" />
                  </IconBtn>
                </div>
              </div>
            ))}
          </section>
        </div>
      )}

      {data.supported ? (
        <button
          type="button"
          onClick={() => setPreview(true)}
          className="fixed bottom-6 right-8 rounded-full bg-[#2c3446] px-10 py-4 text-lg font-semibold text-white shadow-lg hover:bg-[#232a39]"
        >
          View My Menu
        </button>
      ) : null}

      {catModal && features ? (
        <CategoryModal
          siteId={id}
          cat={catModal.cat}
          features={features}
          onClose={() => setCatModal(null)}
          onDone={async (msg, created) => {
            setCatModal(null);
            if (created && features.categoryFromItems) {
              setPending((cur) => [...cur.filter((p) => p.id !== created.id), created]);
              setSelectedCat(created.id);
              flash("ok", "Category ready. Add its first item to save it.");
              return;
            }
            flash("ok", msg);
            await load();
          }}
          onError={(m) => flash("err", m)}
        />
      ) : null}

      {itemModal && features ? (
        <ItemModal
          siteId={id}
          item={itemModal.item}
          categories={categories}
          defaultCategoryId={selectedCat}
          features={features}
          onClose={() => setItemModal(null)}
          onDone={async (msg) => {
            setItemModal(null);
            flash("ok", msg);
            await load();
          }}
        />
      ) : null}

      {confirm ? (
        <Modal title={`Delete ${confirm.kind}?`} onClose={() => setConfirm(null)}>
          <p className="text-sm text-gray-600">
            <strong>{confirm.name}</strong> will be permanently removed from this restaurant&apos;s menu.
          </p>
          <div className="mt-5 flex justify-end gap-3">
            <button type="button" onClick={() => setConfirm(null)} className="text-sm text-[#1a9e88]">
              Cancel
            </button>
            <button type="button" onClick={() => void doDelete()} className="rounded-lg bg-red-600 px-5 py-2 text-sm font-medium text-white">
              Delete
            </button>
          </div>
        </Modal>
      ) : null}

      {copyCat ? (
        <CopyModal
          siteId={id}
          cat={copyCat}
          onClose={() => setCopyCat(null)}
        />
      ) : null}

      {preview ? (
        <Modal title={`${data.site.name} — menu preview`} onClose={() => setPreview(false)} wide>
          <div className="max-h-[70vh] space-y-6 overflow-y-auto pr-1">
            {categories
              .filter((c) => c.isActive)
              .map((c) => {
                const list = items.filter((i) => i.categoryId === c.id && i.isAvailable);
                if (list.length === 0) return null;
                return (
                  <div key={c.id}>
                    <h3 className="border-b pb-1 text-base font-semibold">{c.name}</h3>
                    <ul className="mt-2 space-y-2">
                      {list.map((i) => (
                        <li key={i.id} className="flex items-start justify-between gap-4 text-sm">
                          <div>
                            <p className="font-medium">{i.name}</p>
                            {i.description ? <p className="text-gray-500">{i.description}</p> : null}
                          </div>
                          <span className="shrink-0 font-medium">{money(i.price)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            <p className="text-xs text-gray-400">Shows active categories and available items only.</p>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

/* ----------------------------------------------------------------- */

function CategoryModal({
  siteId,
  cat,
  features,
  onClose,
  onDone,
  onError,
}: {
  siteId: string;
  cat?: MenuCategory;
  features: Features;
  onClose: () => void;
  onDone: (msg: string, created?: { id: string; name: string }) => Promise<void>;
  onError: (m: string) => void;
}) {
  const [name, setName] = useState(cat?.name ?? "");
  const [description, setDescription] = useState(cat?.description ?? "");
  const [sortOrder, setSortOrder] = useState(String(cat?.sortOrder ?? 0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const body: Record<string, unknown> = { name };
    if (features.categoryDescription) body.description = description;
    if (cat && features.categorySort) body.sortOrder = Math.max(0, Math.floor(Number(sortOrder) || 0));
    try {
      const res = await fetch(
        cat ? `/api/sites/${siteId}/menu/categories/${cat.id}` : `/api/sites/${siteId}/menu/categories`,
        {
          method: cat ? "PATCH" : "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setError(j.error ?? "Could not save.");
        return;
      }
      const j = cat ? null : ((await res.json().catch(() => null)) as { id?: string } | null);
      await onDone(cat ? "Category updated." : "Category added.", j?.id ? { id: j.id, name: name.trim() } : undefined);
    } catch {
      onError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={cat ? "Edit category" : "Add category"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="cat-name" className={lbl}>Name *</label>
          <input id="cat-name" className={input} value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        </div>
        {features.categoryDescription ? (
          <div>
            <label htmlFor="cat-desc" className={lbl}>Description</label>
            <input id="cat-desc" className={input} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        ) : null}
        {cat && features.categorySort ? (
          <div>
            <label htmlFor="cat-order" className={lbl}>Display order</label>
            <input id="cat-order" type="number" min={0} className={input} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
            <p className="mt-1 text-xs text-gray-500">Lower numbers appear first on the restaurant&apos;s site.</p>
          </div>
        ) : null}
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className="text-sm text-[#1a9e88]">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="rounded-lg bg-[#1a9e88] px-6 py-2 text-sm font-medium text-white disabled:opacity-60">
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ItemModal({
  siteId,
  item,
  categories,
  defaultCategoryId,
  features,
  onClose,
  onDone,
}: {
  siteId: string;
  item?: MenuItem;
  categories: MenuCategory[];
  defaultCategoryId: string;
  features: Features;
  onClose: () => void;
  onDone: (msg: string) => Promise<void>;
}) {
  const [name, setName] = useState(item?.name ?? "");
  const [price, setPrice] = useState(item ? String(item.price) : "");
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? defaultCategoryId);
  const [description, setDescription] = useState(item?.description ?? "");
  const [image, setImage] = useState(item?.image ?? "");
  const [available, setAvailable] = useState(item?.isAvailable ?? true);
  const [groups, setGroups] = useState<OptionGroup[]>(item?.optionGroups ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const p = Number(price);
    if (!Number.isFinite(p) || p < 0) {
      setError("Enter a valid price.");
      return;
    }
    setBusy(true);
    const body: Record<string, unknown> = { name, price: p, categoryId };
    if (features.description) body.description = description;
    if (features.image) body.image = image;
    if (features.availability) body.isAvailable = available;
    if (features.optionGroups) body.optionGroups = groups;
    try {
      const res = await fetch(item ? `/api/sites/${siteId}/menu/items/${item.id}` : `/api/sites/${siteId}/menu/items`, {
        method: item ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setError(j.error ?? "Could not save.");
        return;
      }
      await onDone(item ? "Item updated." : "Item added.");
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={item ? "Edit item" : "Add item"} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="item-name" className={lbl}>Name *</label>
            <input id="item-name" className={input} value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
          </div>
          <div>
            <label htmlFor="item-price" className={lbl}>Price *</label>
            <input id="item-price"
              type="number"
              step="0.01"
              min={0}
              className={input}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              required
            />
          </div>
        </div>
        <div>
          <label htmlFor="item-cat" className={lbl}>Category *</label>
          <select id="item-cat" className={input} value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        {features.description ? (
          <div>
            <label htmlFor="item-desc" className={lbl}>Description</label>
            <textarea id="item-desc" className={input} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        ) : null}
        {features.image ? (
          <div>
            <label htmlFor="item-image" className={lbl}>Image URL / path</label>
            <input id="item-image" className={input} value={image} onChange={(e) => setImage(e.target.value)} placeholder="/images/menu/item.jpg" />
          </div>
        ) : null}
        {features.availability ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={available} onChange={(e) => setAvailable(e.target.checked)} />
            Available to order
          </label>
        ) : null}
        {features.optionGroups ? (
          <div>
            <p className={`${lbl} mb-2`}>Options (sizes, extras...)</p>
            <OptionGroupsEditor value={groups} onChange={setGroups} />
          </div>
        ) : null}
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <div className="flex justify-end gap-3 pt-1">
          <button type="button" onClick={onClose} className="text-sm text-[#1a9e88]">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="rounded-lg bg-[#1a9e88] px-6 py-2 text-sm font-medium text-white disabled:opacity-60">
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CopyModal({ siteId, cat, onClose }: { siteId: string; cat: MenuCategory; onClose: () => void }) {
  const [sites, setSites] = useState<SiteRow[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<CopyOutcome[] | null>(null);

  useEffect(() => {
    void fetch("/api/sites", { credentials: "include" })
      .then(async (r) => {
        if (!r.ok) {
          setError("You do not have access to the restaurant list, so copying is unavailable.");
          setSites([]);
          return;
        }
        const j = (await r.json()) as { sites: SiteRow[] };
        setSites(j.sites.filter((s) => s._id !== siteId && !s.isArchived));
      })
      .catch(() => setError("Could not load restaurants."));
  }, [siteId]);

  function toggle(id: string) {
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function run() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/sites/${siteId}/menu/copy`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categoryId: cat.id, targetSiteIds: [...picked] }),
      });
      const j = (await res.json()) as { results?: CopyOutcome[]; error?: string };
      if (!res.ok) {
        setError(j.error ?? "Copy failed.");
        return;
      }
      setResults(j.results ?? []);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Copy "${cat.name}" to other restaurants`} onClose={onClose}>
      {results ? (
        <div className="space-y-2 text-sm">
          {results.map((r) => (
            <div key={r.siteId} className={`rounded-lg px-3 py-2 ${r.ok ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-800"}`}>
              <p className="font-medium">{r.siteName}</p>
              <p className="text-xs">
                {r.ok
                  ? `${r.categoryCreated ? "Category created. " : "Existing category used. "}${r.itemsCreated} item${r.itemsCreated === 1 ? "" : "s"} added, ${r.itemsSkipped} already there.`
                  : r.error}
              </p>
            </div>
          ))}
          <div className="flex justify-end pt-2">
            <button type="button" onClick={onClose} className="rounded-lg bg-[#1a9e88] px-6 py-2 text-sm font-medium text-white">
              Done
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            Copies the category and its {cat.itemCount} item{cat.itemCount === 1 ? "" : "s"} (name, price, description,
            image path, availability). Items that already exist in the target category are skipped. Image paths are
            copied as-is.
          </p>
          {sites === null ? <p className="text-sm text-gray-500">Loading restaurants…</p> : null}
          <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-gray-200 p-2">
            {(sites ?? []).map((s) => (
              <label key={s._id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-gray-50">
                <input type="checkbox" checked={picked.has(s._id)} onChange={() => toggle(s._id)} />
                {s.name}
              </label>
            ))}
          </div>
          {sites && sites.length > 0 ? (
            <button
              type="button"
              className="text-xs text-[#1a9e88]"
              onClick={() => setPicked(picked.size === sites.length ? new Set() : new Set(sites.map((s) => s._id)))}
            >
              {picked.size === sites.length ? "Clear all" : "Select all"}
            </button>
          ) : null}
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <div className="flex justify-end gap-3 pt-1">
            <button type="button" onClick={onClose} className="text-sm text-[#1a9e88]">
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || picked.size === 0}
              onClick={() => void run()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1a9e88] px-6 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {busy ? "Copying…" : `Copy to ${picked.size || ""} restaurant${picked.size === 1 ? "" : "s"}`}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
