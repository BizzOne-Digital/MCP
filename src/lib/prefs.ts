"use client";

import { useCallback, useEffect, useState } from "react";

// Display preferences saved on the My Account page (timezone + currency).
type Prefs = { timezone: string; currency: string };

const DEFAULTS: Prefs = { timezone: "Asia/Karachi", currency: "USD" };
let cached: Prefs | null = null;

export function usePrefs() {
  const [prefs, setPrefs] = useState<Prefs>(cached ?? DEFAULTS);

  useEffect(() => {
    if (cached) return;
    void fetch("/api/account", { credentials: "include" })
      .then((r) => r.json())
      .then((d: Partial<Prefs>) => {
        cached = {
          timezone: d.timezone || DEFAULTS.timezone,
          currency: d.currency || DEFAULTS.currency,
        };
        setPrefs(cached);
      })
      .catch(() => undefined);
  }, []);

  const money = useCallback(
    (n: number) => {
      try {
        return new Intl.NumberFormat(undefined, {
          style: "currency",
          currency: prefs.currency,
        }).format(n);
      } catch {
        return `${prefs.currency} ${n.toFixed(2)}`;
      }
    },
    [prefs.currency]
  );

  const dateTime = useCallback(
    (value: string | Date) => {
      try {
        return new Date(value).toLocaleString(undefined, { timeZone: prefs.timezone });
      } catch {
        return new Date(value).toLocaleString();
      }
    },
    [prefs.timezone]
  );

  return { ...prefs, money, dateTime };
}

/** Call after saving preferences so other pages pick them up. */
export function setCachedPrefs(p: Prefs) {
  cached = p;
}
