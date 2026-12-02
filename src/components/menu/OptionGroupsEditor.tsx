"use client";

import { Plus, Trash2 } from "lucide-react";
import type { OptionGroup } from "@/lib/menu/adapter";

const field = "rounded-md border border-gray-200 px-2 py-1.5 text-sm";

export function OptionGroupsEditor({
  value,
  onChange,
}: {
  value: OptionGroup[];
  onChange: (v: OptionGroup[]) => void;
}) {
  function setGroup(i: number, patch: Partial<OptionGroup>) {
    onChange(value.map((g, idx) => (idx === i ? { ...g, ...patch } : g)));
  }
  function setOption(gi: number, oi: number, patch: Partial<OptionGroup["options"][number]>) {
    onChange(
      value.map((g, idx) =>
        idx === gi ? { ...g, options: g.options.map((o, j) => (j === oi ? { ...o, ...patch } : o)) } : g
      )
    );
  }

  return (
    <div className="space-y-3">
      {value.map((g, gi) => (
        <div key={gi} className="rounded-lg border border-gray-200 bg-gray-50 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              className={`${field} min-w-[160px] flex-1 font-medium`}
              placeholder="Group name (e.g. Choice of Size)"
              value={g.label}
              onChange={(e) => setGroup(gi, { label: e.target.value })}
            />
            <label className="flex items-center gap-1.5 text-xs text-gray-600">
              <input
                type="checkbox"
                checked={g.isRequired}
                onChange={(e) =>
                  setGroup(gi, { isRequired: e.target.checked, minSelect: e.target.checked ? Math.max(1, g.minSelect) : g.minSelect })
                }
              />
              Required
            </label>
            <label className="flex items-center gap-1 text-xs text-gray-600">
              Min
              <input
                type="number"
                min={0}
                className={`${field} w-16`}
                value={g.minSelect}
                onChange={(e) => setGroup(gi, { minSelect: Number(e.target.value) })}
              />
            </label>
            <label className="flex items-center gap-1 text-xs text-gray-600">
              Max
              <input
                type="number"
                min={0}
                className={`${field} w-16`}
                value={g.maxSelect}
                onChange={(e) => setGroup(gi, { maxSelect: Number(e.target.value) })}
              />
            </label>
            <button
              type="button"
              aria-label="Remove group"
              onClick={() => onChange(value.filter((_, idx) => idx !== gi))}
              className="rounded p-1.5 text-red-500 hover:bg-red-50"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-2 space-y-1.5">
            {g.options.map((o, oi) => (
              <div key={oi} className="flex flex-wrap items-center gap-2">
                <input
                  className={`${field} min-w-[140px] flex-1`}
                  placeholder="Option name"
                  value={o.label}
                  onChange={(e) => setOption(gi, oi, { label: e.target.value })}
                />
                <input
                  type="number"
                  step="0.01"
                  className={`${field} w-24`}
                  placeholder="+ price"
                  value={o.priceModifier}
                  onChange={(e) => setOption(gi, oi, { priceModifier: Number(e.target.value) })}
                />
                <input
                  className={`${field} w-28`}
                  placeholder="Badge"
                  value={o.badge}
                  onChange={(e) => setOption(gi, oi, { badge: e.target.value })}
                />
                <button
                  type="button"
                  aria-label="Remove option"
                  onClick={() => setGroup(gi, { options: g.options.filter((_, j) => j !== oi) })}
                  className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-red-500"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() =>
              setGroup(gi, { options: [...g.options, { key: "", label: "", priceModifier: 0, badge: "" }] })
            }
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#1a9e88]"
          >
            <Plus className="h-3.5 w-3.5" /> Add option
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          onChange([
            ...value,
            { key: "", label: "", minSelect: 0, maxSelect: 1, isRequired: false, options: [{ key: "", label: "", priceModifier: 0, badge: "" }] },
          ])
        }
        className="inline-flex items-center gap-1 rounded-md border border-dashed border-gray-300 px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-50"
      >
        <Plus className="h-4 w-4" /> Add option group
      </button>
    </div>
  );
}
