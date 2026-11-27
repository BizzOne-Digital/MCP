"use client";

import { useEffect, useRef } from "react";
import { playNewOrderNotification } from "@/lib/play-order-notification";

type Order = { id: string; siteId: string };

export function PaidOrderNotifier() {
  const seenRef = useRef<Set<string>>(new Set());
  const readyRef = useRef(false);
  const sinceRef = useRef<string | null>(null);

  useEffect(() => {
    async function poll(notify: boolean) {
      try {
        const res = await fetch(
          sinceRef.current
            ? `/api/orders?since=${encodeURIComponent(sinceRef.current)}`
            : "/api/orders",
          { credentials: "include" }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { orders?: Order[]; fetchedAt?: string };
        const orders = data.orders ?? [];
        // Next polls only ask for orders newer than 2 minutes before this fetch.
        if (data.fetchedAt) {
          sinceRef.current = new Date(
            new Date(data.fetchedAt).getTime() - 120_000
          ).toISOString();
        }

        if (!readyRef.current) {
          for (const o of orders) {
            seenRef.current.add(`${o.siteId}:${o.id}`);
          }
          readyRef.current = true;
          return;
        }

        if (!notify) return;

        let hasNew = false;
        for (const o of orders) {
          const key = `${o.siteId}:${o.id}`;
          if (!seenRef.current.has(key)) {
            seenRef.current.add(key);
            hasNew = true;
          }
        }
        if (hasNew) {
          playNewOrderNotification();
          window.dispatchEvent(new CustomEvent("mcp:orders-updated"));
        }
      } catch {
        /* ignore network blips */
      }
    }

    void poll(false);
    const id = window.setInterval(() => void poll(true), 15000);
    return () => window.clearInterval(id);
  }, []);

  return null;
}
