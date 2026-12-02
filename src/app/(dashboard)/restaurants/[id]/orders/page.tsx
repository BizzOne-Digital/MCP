"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { usePrefs } from "@/lib/prefs";

type Order = {
  id: string;
  orderNumber?: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  createdAt: string;
  total: number;
};

export default function RestaurantOrdersPage() {
  const { id } = useParams<{ id: string }>();
  const { money, dateTime } = usePrefs();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/orders?siteId=${id}`, { credentials: "include" });
      if (!res.ok) {
        setError("Could not load orders.");
        return;
      }
      setOrders(((await res.json()) as { orders?: Order[] }).orders ?? []);
      setError("");
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
    window.addEventListener("mcp:orders-updated", load);
    return () => window.removeEventListener("mcp:orders-updated", load);
  }, [load]);

  const total = orders.reduce((s, o) => s + o.total, 0);

  return (
    <div className="p-4 md:p-8">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">Orders</h1>
          <p className="text-sm text-gray-500">Paid orders for this restaurant.</p>
        </div>
        <span className="rounded-full bg-white px-4 py-1.5 text-sm font-medium text-gray-700 ring-1 ring-gray-200">
          {loading ? "Loading…" : `${orders.length} orders · ${money(total)}`}
        </span>
      </div>
      {error ? <p className="mb-3 text-sm text-red-600">{error}</p> : null}
      <div className="overflow-x-auto rounded-md border border-gray-200 bg-white">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="bg-[#f4f5f7] text-xs uppercase text-gray-500">
            <tr>
              <th className="px-4 py-3">Order #</th>
              <th className="px-3 py-3">Customer</th>
              <th className="px-3 py-3">Phone</th>
              <th className="px-3 py-3">Email</th>
              <th className="px-3 py-3">Date</th>
              <th className="px-3 py-3">Total</th>
            </tr>
          </thead>
          <tbody>
            {!loading && orders.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-6 py-10 text-center text-gray-500">
                  No paid orders yet.
                </td>
              </tr>
            ) : (
              orders.map((o) => (
                <tr key={o.id} className="border-t border-gray-100">
                  <td className="whitespace-nowrap px-4 py-3">{o.orderNumber ?? o.id.slice(-8)}</td>
                  <td className="px-3 py-3">{o.customerName ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-3">{o.customerPhone ?? "—"}</td>
                  <td className="max-w-[200px] truncate px-3 py-3">{o.customerEmail ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-gray-600">{dateTime(o.createdAt)}</td>
                  <td className="whitespace-nowrap px-3 py-3 font-medium">{money(o.total)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
