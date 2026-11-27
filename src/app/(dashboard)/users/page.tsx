"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Eye, EyeOff, KeyRound, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  emptyPermissions,
  PERMISSION_LABELS,
  RESTAURANT_ACTIONS,
  type Permissions,
} from "@/lib/permissions";

type PanelUser = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: "admin" | "user";
  permissions: Permissions | null;
};

const ACTION_ERROR =
  "Select at least one Restaurant List action, or turn off Restaurant List access.";

function summarize(u: PanelUser): string {
  if (u.role === "admin") return "Admin — full access";
  const p = u.permissions;
  if (!p) return "No access yet";
  const parts: string[] = [];
  if (p.dashboard) parts.push("Dashboard");
  if (p.restaurantList) {
    const n = RESTAURANT_ACTIONS.filter((k) => p[k]).length;
    parts.push(`Restaurant List (${n}/${RESTAURANT_ACTIONS.length} actions)`);
  }
  return parts.length ? parts.join(", ") : "No access yet";
}

function generatePassword(length = 14) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*";
  const buf = new Uint32Array(length);
  crypto.getRandomValues(buf);
  return Array.from(buf, (n) => chars[n % chars.length]).join("");
}

function PermissionsEditor({
  value,
  onChange,
}: {
  value: Permissions;
  onChange: (p: Permissions) => void;
}) {
  function set(key: keyof Permissions, checked: boolean) {
    onChange({ ...value, [key]: checked });
  }
  function setRestaurantList(checked: boolean) {
    const next = { ...value, restaurantList: checked };
    if (!checked) for (const k of RESTAURANT_ACTIONS) next[k] = false;
    onChange(next);
  }
  return (
    <div>
      <p className="mb-2 text-sm font-semibold">Page Access Permissions</p>
      <div className="space-y-2.5 text-sm">
        <label className="flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={value.dashboard}
            onChange={(e) => set("dashboard", e.target.checked)}
          />
          {PERMISSION_LABELS.dashboard}
        </label>
        <label className="flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={value.restaurantList}
            onChange={(e) => setRestaurantList(e.target.checked)}
          />
          {PERMISSION_LABELS.restaurantList}
        </label>
        {value.restaurantList ? (
          <div className="ml-6 space-y-2 border-l border-gray-200 pl-3 text-gray-600">
            {RESTAURANT_ACTIONS.map((k) => (
              <label key={k} className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={value[k]}
                  onChange={(e) => set(k, e.target.checked)}
                />
                {PERMISSION_LABELS[k]}
              </label>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function hasActionError(p: Permissions) {
  return p.restaurantList && !RESTAURANT_ACTIONS.some((k) => p[k]);
}

const input = "mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm";
const label = "text-xs font-medium text-gray-500";

export default function UsersPage() {
  const [users, setUsers] = useState<PanelUser[]>([]);
  const [currentEmail, setCurrentEmail] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<PanelUser | null>(null);
  const [deleting, setDeleting] = useState<PanelUser | null>(null);
  const [toast, setToast] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/users", { credentials: "include" });
      if (!res.ok) {
        setLoadError("Could not load users.");
        return;
      }
      const data = (await res.json()) as { users: PanelUser[]; currentEmail: string };
      setUsers(data.users);
      setCurrentEmail(data.currentEmail);
      setLoadError("");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function flash(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(""), 4000);
  }

  /* ---------- create ---------- */
  const [cFirst, setCFirst] = useState("");
  const [cLast, setCLast] = useState("");
  const [cEmail, setCEmail] = useState("");
  const [cPassword, setCPassword] = useState("");
  const [cShow, setCShow] = useState(false);
  const [cPerms, setCPerms] = useState<Permissions>(emptyPermissions());
  const [cError, setCError] = useState("");
  const [cBusy, setCBusy] = useState(false);

  function openCreate() {
    setCFirst("");
    setCLast("");
    setCEmail("");
    setCPassword("");
    setCShow(false);
    setCPerms(emptyPermissions());
    setCError("");
    setCreateOpen(true);
  }

  async function submitCreate(e: React.FormEvent) {
    e.preventDefault();
    setCError("");
    if (hasActionError(cPerms)) {
      setCError(ACTION_ERROR);
      return;
    }
    setCBusy(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: cFirst,
          lastName: cLast,
          email: cEmail,
          password: cPassword,
          permissions: cPerms,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setCError(data.error ?? "Could not create user");
        return;
      }
      setCreateOpen(false);
      flash("User created. Share the email and password with them securely.");
      await load();
    } catch {
      setCError("Could not reach server");
    } finally {
      setCBusy(false);
    }
  }

  /* ---------- edit ---------- */
  const [ePerms, setEPerms] = useState<Permissions>(emptyPermissions());
  const [ePassword, setEPassword] = useState("");
  const [eError, setEError] = useState("");
  const [eBusy, setEBusy] = useState(false);

  function openEdit(u: PanelUser) {
    setEditing(u);
    setEPerms(u.permissions ?? emptyPermissions());
    setEPassword("");
    setEError("");
  }

  async function submitEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setEError("");
    if (editing.role === "user" && hasActionError(ePerms)) {
      setEError(ACTION_ERROR);
      return;
    }
    setEBusy(true);
    try {
      const res = await fetch(`/api/users/${editing.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editing.role === "user" ? { permissions: ePerms } : {}),
          ...(ePassword ? { password: ePassword } : {}),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setEError(data.error ?? "Could not save changes");
        return;
      }
      setEditing(null);
      flash("User updated.");
      await load();
    } catch {
      setEError("Could not reach server");
    } finally {
      setEBusy(false);
    }
  }

  /* ---------- delete ---------- */
  const [dBusy, setDBusy] = useState(false);
  async function confirmDelete() {
    if (!deleting) return;
    setDBusy(true);
    try {
      const res = await fetch(`/api/users/${deleting.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        flash("User deleted.");
        setDeleting(null);
        await load();
      } else {
        const data = (await res.json()) as { error?: string };
        flash(data.error ?? "Delete failed");
        setDeleting(null);
      }
    } finally {
      setDBusy(false);
    }
  }

  function copyPassword(pw: string) {
    void navigator.clipboard?.writeText(pw).then(() => flash("Password copied."));
  }

  return (
    <div className="p-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Manage Users</h1>
          <p className="mt-1 text-sm text-[var(--mo-muted)]">
            Create users and control exactly which pages and actions they can use.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--mo-teal)] px-4 py-2.5 text-sm font-medium text-gray-800"
        >
          <Plus className="h-4 w-4" />
          Create User
        </button>
      </div>

      {toast ? (
        <div className="mb-4 rounded-lg bg-teal-50 px-4 py-3 text-sm text-teal-900">{toast}</div>
      ) : null}
      {loadError ? (
        <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{loadError}</div>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-[var(--mo-border)] bg-white shadow-sm">
        <table className="w-full min-w-[700px] text-left text-sm">
          <thead className="bg-gray-50 text-xs uppercase text-gray-500">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Permissions</th>
              <th className="px-4 py-3 text-center">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={4} className="px-4 py-12 text-center text-gray-500">
                  Loading…
                </td>
              </tr>
            ) : users.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-12 text-center text-gray-500">
                  No users yet. Create one to get started.
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <tr key={u.id} className="border-t border-gray-100">
                  <td className="px-4 py-3 font-medium">
                    {`${u.firstName} ${u.lastName}`.trim() || "—"}
                    {u.email === currentEmail ? (
                      <span className="ml-2 rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-teal-700">
                        You
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">{u.email}</td>
                  <td className="px-4 py-3 text-gray-600">{summarize(u)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEdit(u)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                      >
                        {u.role === "user" ? (
                          <Pencil className="h-3.5 w-3.5" />
                        ) : (
                          <KeyRound className="h-3.5 w-3.5" />
                        )}
                        {u.role === "user" ? "Edit" : "Reset password"}
                      </button>
                      {u.role === "user" ? (
                        <button
                          type="button"
                          onClick={() => setDeleting(u)}
                          aria-label="Delete user"
                          className="rounded-md border border-gray-200 p-1.5 text-red-500 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Create user */}
      {createOpen ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 px-4 py-8">
          <form
            onSubmit={submitCreate}
            className="my-auto w-full max-w-md space-y-4 rounded-xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Create User</h2>
              <button type="button" onClick={() => setCreateOpen(false)} aria-label="Close">
                <X className="h-5 w-5 text-gray-400" />
              </button>
            </div>
            <div>
              <label className={label}>FIRST NAME *</label>
              <input className={input} value={cFirst} onChange={(e) => setCFirst(e.target.value)} required />
            </div>
            <div>
              <label className={label}>LAST NAME *</label>
              <input className={input} value={cLast} onChange={(e) => setCLast(e.target.value)} required />
            </div>
            <div>
              <label className={label}>EMAIL *</label>
              <input
                type="email"
                className={input}
                value={cEmail}
                onChange={(e) => setCEmail(e.target.value)}
                required
              />
            </div>
            <div>
              <div className="flex items-center justify-between">
                <label className={label}>PASSWORD * (min 8 characters)</label>
                <button
                  type="button"
                  className="text-xs text-[var(--mo-teal-dark)] hover:underline"
                  onClick={() => {
                    setCPassword(generatePassword());
                    setCShow(true);
                  }}
                >
                  Generate
                </button>
              </div>
              <div className="relative mt-1">
                <input
                  type={cShow ? "text" : "password"}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 pr-20 text-sm"
                  value={cPassword}
                  onChange={(e) => setCPassword(e.target.value)}
                  minLength={8}
                  required
                />
                <div className="absolute right-2 top-1/2 flex -translate-y-1/2 gap-1 text-gray-400">
                  <button type="button" onClick={() => setCShow((s) => !s)} aria-label="Show password">
                    {cShow ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => copyPassword(cPassword)}
                    aria-label="Copy password"
                    disabled={!cPassword}
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
            <PermissionsEditor value={cPerms} onChange={setCPerms} />
            {cError ? <p className="text-sm text-red-500">{cError}</p> : null}
            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="text-sm text-[var(--mo-teal-dark)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={cBusy}
                className="rounded-lg bg-[var(--mo-teal)] px-6 py-2 text-sm font-medium text-gray-800 disabled:opacity-60"
              >
                {cBusy ? "Creating…" : "Create User"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Edit user */}
      {editing ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 px-4 py-8">
          <form
            onSubmit={submitEdit}
            className="my-auto w-full max-w-md space-y-4 rounded-xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-semibold">
                  {editing.role === "user" ? "Edit Permissions" : "Reset Password"}
                </h2>
                <p className="text-xs text-gray-500">{editing.email}</p>
              </div>
              <button type="button" onClick={() => setEditing(null)} aria-label="Close">
                <X className="h-5 w-5 text-gray-400" />
              </button>
            </div>
            {editing.role === "user" ? (
              <PermissionsEditor value={ePerms} onChange={setEPerms} />
            ) : (
              <p className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-600">
                Admins always have full access. You can only reset their password.
              </p>
            )}
            <div>
              <label className={label}>NEW PASSWORD (optional, min 8 characters)</label>
              <input
                type="password"
                className={input}
                value={ePassword}
                onChange={(e) => setEPassword(e.target.value)}
                minLength={8}
                autoComplete="new-password"
              />
            </div>
            {eError ? <p className="text-sm text-red-500">{eError}</p> : null}
            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-sm text-[var(--mo-teal-dark)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={eBusy || (editing.role === "admin" && !ePassword)}
                className="rounded-lg bg-[var(--mo-teal)] px-6 py-2 text-sm font-medium text-gray-800 disabled:opacity-60"
              >
                {eBusy ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Delete confirm */}
      {deleting ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-sm space-y-4 rounded-xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold">Delete user?</h2>
            <p className="text-sm text-gray-600">
              {deleting.email} will lose access immediately. This cannot be undone.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleting(null)}
                className="text-sm text-[var(--mo-teal-dark)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmDelete()}
                disabled={dBusy}
                className="rounded-lg bg-red-600 px-5 py-2 text-sm font-medium text-white disabled:opacity-60"
              >
                {dBusy ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
