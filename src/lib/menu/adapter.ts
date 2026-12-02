import mongoose from "mongoose";
import { slugFromName } from "@/lib/slug";
import {
  MenuError,
  num,
  str,
  validatePrice,
  type CategoryInput,
  type CopyResult,
  type Doc,
  type ItemInput,
  type MenuCategory,
  type MenuFeatures,
  type MenuItem,
  type OptionGroup,
} from "./types";
import {
  detectDriverLayout,
  driverCreateCategory,
  driverCreateItem,
  driverDeleteCategory,
  driverDeleteItem,
  driverFeatures,
  driverRead,
  driverUpdateCategory,
  driverUpdateItem,
  type DriverLayout,
} from "./drivers";

export { MenuError };
export type { CategoryInput, CopyResult, ItemInput, MenuCategory, MenuFeatures, MenuItem, OptionGroup };

/**
 * Menu adapter for restaurant databases.
 *
 * Restaurant sites do not share one schema: field names differ (image / imageUrl,
 * sortOrder / displayOrder, category / categoryId ...). Instead of hard-coding each
 * site, the layout is DETECTED from the data and VERIFIED (every sampled item must
 * point at a real category by _id). If anything does not fit, the site is reported as
 * unsupported and nothing is ever written to it.
 */

type Conn = mongoose.Connection;
const ObjectId = mongoose.Types.ObjectId;

export type FlatLayout = {
  kind: "flat";
  catCollection: string;
  itemCollection: string;
  cat: {
    name: string;
    description?: string;
    sortOrder?: string;
    active?: string;
    slug?: string;
  };
  item: {
    name: string;
    description?: string;
    price: string;
    image?: string;
    available?: string;
    category: string;
    categoryAsObjectId: boolean;
    sortOrder?: string;
    slug?: string;
    options?: string;
    optionsGrouped: boolean;
  };
  /** Extra fields (and the values to give new documents) copied from existing docs. */
  catDefaults: Doc;
  itemDefaults: Doc;
  hasTimestamps: boolean;
  hasVersion: boolean;
};

export type MenuLayout = FlatLayout | DriverLayout;

export type LayoutResult =
  | { ok: true; layout: MenuLayout }
  | { ok: false; reason: string };

/* ------------------------------------------------------------------ */
/* Layout detection                                                    */
/* ------------------------------------------------------------------ */

const layoutCache = new Map<string, { at: number; result: LayoutResult }>();
const CACHE_MS = 60_000;

function firstKey(doc: Doc | null, candidates: string[]): string | undefined {
  if (!doc) return undefined;
  return candidates.find((k) => k in doc);
}

const SKIP = new Set(["_id", "__v", "createdAt", "updatedAt"]);

/**
 * For fields we do not edit, work out sensible starting values for NEW documents by
 * looking at existing ones: arrays -> [], booleans -> false, numbers -> 0, strings ->
 * the shared constant (e.g. currency) or "".
 */
function deriveDefaults(samples: Doc[], mapped: Set<string>): Doc {
  const out: Doc = {};
  const keys = new Set<string>();
  for (const s of samples) for (const k of Object.keys(s)) keys.add(k);
  for (const k of keys) {
    if (SKIP.has(k) || mapped.has(k)) continue;
    const vals = samples.map((s) => s[k]).filter((v) => v !== undefined && v !== null);
    if (vals.length === 0) continue;
    const v = vals[0];
    if (Array.isArray(v)) out[k] = [];
    else if (typeof v === "boolean") out[k] = false;
    else if (typeof v === "number") out[k] = 0;
    else if (typeof v === "string") {
      const constant = vals.every((x) => x === v) && vals.length > 1 && v.length <= 12;
      out[k] = constant ? v : "";
    }
  }
  return out;
}

export async function detectLayout(conn: Conn, cacheKey: string): Promise<LayoutResult> {
  const hit = layoutCache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;
  const result = await detectLayoutUncached(conn);
  layoutCache.set(cacheKey, { at: Date.now(), result });
  return result;
}

export function clearLayoutCache(cacheKey: string) {
  layoutCache.delete(cacheKey);
}

async function detectLayoutUncached(conn: Conn): Promise<LayoutResult> {
  const dbHandle = conn.db;
  if (!dbHandle) return { ok: false, reason: "Database is not connected." };
  const names = new Set((await dbHandle.listCollections().toArray()).map((c) => c.name));

  const catCollection = ["categories", "menucategories"].find((n) => names.has(n));
  const itemCollection = ["menuitems"].find((n) => names.has(n));

  if (!(catCollection && itemCollection)) {
    const driver = await detectDriverLayout(conn, names);
    if (driver) return { ok: true, layout: driver };
  }

  if (!itemCollection || !catCollection) {
    if (names.has("products")) {
      return { ok: false, reason: "This site keeps products in a separate 'products' collection (different menu layout)." };
    }
    if (names.has("store_menus") || names.has("menusnapshots")) {
      return { ok: false, reason: "This site stores its whole menu as one snapshot document (different menu layout)." };
    }
    if (catCollection) {
      const sample = (await conn.collection(catCollection).findOne({})) as Doc | null;
      if (sample && Array.isArray(sample.products)) {
        return { ok: false, reason: "This site stores products inside each category document (different menu layout)." };
      }
    }
    return { ok: false, reason: "No supported menu collections found for this site." };
  }

  const catSamples = (await conn.collection(catCollection).find({}).limit(20).toArray()) as Doc[];
  const itemSamples = (await conn.collection(itemCollection).find({}).limit(20).toArray()) as Doc[];
  const cs = catSamples[0] ?? null;
  const is = itemSamples[0] ?? null;

  const catName = firstKey(cs, ["name", "title"]) ?? "name";
  const itemName = firstKey(is, ["name", "title"]) ?? "name";
  const itemPrice = firstKey(is, ["price", "basePrice"]) ?? "price";
  const itemCategory = firstKey(is, ["category", "categoryId"]) ?? "category";

  // Verification: every sampled item must reference an existing category by _id.
  if (itemSamples.length > 0) {
    const allCats = (await conn.collection(catCollection).find({}, { projection: { _id: 1 } }).toArray()) as Doc[];
    const ids = new Set(allCats.map((c) => String(c._id)));
    const unresolved = itemSamples.filter((i) => !ids.has(String(i[itemCategory])));
    if (unresolved.length > 0) {
      return { ok: false, reason: "Items do not reference categories by _id (different menu layout)." };
    }
  }

  const optionsKey = firstKey(is, ["options"]);
  const firstOpt = Array.isArray(is?.[optionsKey ?? ""]) ? ((is?.[optionsKey ?? ""] as Doc[])[0] ?? null) : null;
  const optionsGrouped = !!(firstOpt && "groupKey" in firstOpt && "label" in firstOpt);

  const catMap = {
    name: catName,
    description: firstKey(cs, ["description"]),
    sortOrder: firstKey(cs, ["sortOrder", "displayOrder", "order"]),
    active: firstKey(cs, ["isActive", "active"]),
    slug: firstKey(cs, ["slug"]),
  };
  const itemMap = {
    name: itemName,
    description: firstKey(is, ["description"]),
    price: itemPrice,
    image: firstKey(is, ["image", "imageUrl"]),
    available: firstKey(is, ["isAvailable", "available"]),
    category: itemCategory,
    categoryAsObjectId: is ? is[itemCategory] instanceof ObjectId : true,
    sortOrder: firstKey(is, ["sortOrder", "displayOrder", "order"]),
    slug: firstKey(is, ["slug"]),
    options: optionsKey,
    optionsGrouped,
  };

  const mappedCat = new Set(Object.values(catMap).filter((v): v is string => typeof v === "string"));
  const mappedItem = new Set(
    Object.entries(itemMap)
      .filter(([k, v]) => typeof v === "string" && k !== "optionsGrouped")
      .map(([, v]) => v as string)
  );

  return {
    ok: true,
    layout: {
      kind: "flat",
      catCollection,
      itemCollection,
      cat: catMap,
      item: itemMap,
      catDefaults: deriveDefaults(catSamples, mappedCat),
      itemDefaults: deriveDefaults(itemSamples, mappedItem),
      hasTimestamps: !!(cs?.createdAt || is?.createdAt),
      hasVersion: !!(cs && "__v" in cs) || !!(is && "__v" in is),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function toObjectId(id: string, what: string): mongoose.Types.ObjectId {
  if (!ObjectId.isValid(id)) throw new MenuError(`${what} not found`, 404);
  return new ObjectId(id);
}

function categoryRef(layout: FlatLayout, categoryId: string) {
  return layout.item.categoryAsObjectId ? toObjectId(categoryId, "Category") : categoryId;
}

export function normalizeOptions(raw: unknown): OptionGroup[] {
  if (!Array.isArray(raw)) return [];
  const groups = new Map<string, OptionGroup>();
  for (const o of raw as Doc[]) {
    const gk = str(o.groupKey) || "options";
    let g = groups.get(gk);
    if (!g) {
      g = {
        key: gk,
        label: str(o.groupLabel) || gk,
        minSelect: num(o.minSelect, 0),
        maxSelect: num(o.maxSelect, 1),
        isRequired: o.isRequired === true,
        options: [],
      };
      groups.set(gk, g);
    }
    g.options.push({
      key: str(o.key),
      label: str(o.label),
      priceModifier: num(o.priceModifier, 0),
      badge: str(o.badge),
    });
  }
  return [...groups.values()];
}

export function denormalizeOptions(groups: OptionGroup[]): Doc[] {
  const out: Doc[] = [];
  const usedKeys = new Set<string>();
  let order = 0;
  for (const g of groups) {
    const label = g.label.trim();
    if (!label) throw new MenuError("Every option group needs a name.");
    const groupKey = slugFromName(g.key || label) || "group";
    const min = Math.max(0, Math.floor(num(g.minSelect, 0)));
    const max = Math.max(min, Math.floor(num(g.maxSelect, 1)));
    for (const opt of g.options) {
      const optLabel = opt.label.trim();
      if (!optLabel) throw new MenuError(`Group "${label}" has an option without a name.`);
      let key = opt.key || `${groupKey}-${slugFromName(optLabel)}`;
      let n = 2;
      while (usedKeys.has(key)) key = `${opt.key || `${groupKey}-${slugFromName(optLabel)}`}-${n++}`;
      usedKeys.add(key);
      out.push({
        key,
        label: optLabel,
        priceModifier: Math.round(num(opt.priceModifier, 0) * 100) / 100,
        groupKey,
        groupLabel: label,
        minSelect: min,
        maxSelect: max,
        isRequired: g.isRequired === true,
        sortOrder: order++,
        badge: opt.badge ?? "",
      });
    }
  }
  return out;
}

async function uniqueSlug(conn: Conn, collection: string, field: string, base: string): Promise<string> {
  const root = slugFromName(base) || "item";
  let candidate = root;
  let n = 2;
  while (await conn.collection(collection).findOne({ [field]: candidate }, { projection: { _id: 1 } })) {
    candidate = `${root}-${n++}`;
    if (n > 500) throw new MenuError("Could not generate a unique name slug.");
  }
  return candidate;
}

function stamp(layout: FlatLayout, doc: Doc, creating: boolean) {
  const now = new Date();
  if (layout.hasTimestamps) {
    if (creating) doc.createdAt = now;
    doc.updatedAt = now;
  }
  if (creating && layout.hasVersion) doc.__v = 0;
}

/* ------------------------------------------------------------------ */
/* Read                                                                */
/* ------------------------------------------------------------------ */

async function flatReadMenu(conn: Conn, layout: FlatLayout) {
  const catDocs = (await conn.collection(layout.catCollection).find({}).toArray()) as Doc[];
  const itemDocs = (await conn.collection(layout.itemCollection).find({}).toArray()) as Doc[];

  const counts = new Map<string, number>();
  for (const i of itemDocs) {
    const k = String(i[layout.item.category]);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }

  const categories: MenuCategory[] = catDocs
    .map((c) => ({
      id: String(c._id),
      name: str(c[layout.cat.name]),
      description: layout.cat.description ? str(c[layout.cat.description]) : "",
      sortOrder: layout.cat.sortOrder ? num(c[layout.cat.sortOrder]) : 0,
      isActive: layout.cat.active ? c[layout.cat.active] !== false : true,
      itemCount: counts.get(String(c._id)) ?? 0,
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

  const items: MenuItem[] = itemDocs
    .map((i) => ({
      id: String(i._id),
      name: str(i[layout.item.name]),
      description: layout.item.description ? str(i[layout.item.description]) : "",
      price: num(i[layout.item.price]),
      categoryId: String(i[layout.item.category]),
      image: layout.item.image ? str(i[layout.item.image]) : "",
      isAvailable: layout.item.available ? i[layout.item.available] !== false : true,
      sortOrder: layout.item.sortOrder ? num(i[layout.item.sortOrder]) : 0,
      optionGroups:
        layout.item.optionsGrouped && layout.item.options
          ? normalizeOptions(i[layout.item.options])
          : null,
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

  return { categories, items };
}

/* ------------------------------------------------------------------ */
/* Categories                                                          */
/* ------------------------------------------------------------------ */

async function flatCreateCategory(conn: Conn, layout: FlatLayout, input: CategoryInput) {
  const name = input.name?.trim();
  if (!name) throw new MenuError("Category name is required.");

  const col = conn.collection(layout.catCollection);
  const existing = (await col.find({}, { projection: { [layout.cat.name]: 1 } }).toArray()) as Doc[];
  if (existing.some((c) => str(c[layout.cat.name]).toLowerCase() === name.toLowerCase())) {
    throw new MenuError("A category with this name already exists.", 409);
  }

  let sortOrder = input.sortOrder;
  if (sortOrder === undefined && layout.cat.sortOrder) {
    const last = (await col
      .find({}, { projection: { [layout.cat.sortOrder]: 1 } })
      .sort({ [layout.cat.sortOrder]: -1 })
      .limit(1)
      .toArray()) as Doc[];
    sortOrder = last.length ? num(last[0][layout.cat.sortOrder]) + 1 : 0;
  }

  const doc: Doc = { ...layout.catDefaults, [layout.cat.name]: name };
  if (layout.cat.description) doc[layout.cat.description] = input.description?.trim() ?? "";
  if (layout.cat.sortOrder) doc[layout.cat.sortOrder] = sortOrder ?? 0;
  if (layout.cat.active) doc[layout.cat.active] = input.isActive ?? true;
  if (layout.cat.slug) doc[layout.cat.slug] = await uniqueSlug(conn, layout.catCollection, layout.cat.slug, name);
  stamp(layout, doc, true);

  const res = await col.insertOne(doc);
  return String(res.insertedId);
}

async function flatUpdateCategory(conn: Conn, layout: FlatLayout, id: string, input: CategoryInput) {
  const col = conn.collection(layout.catCollection);
  const _id = toObjectId(id, "Category");
  const current = (await col.findOne({ _id })) as Doc | null;
  if (!current) throw new MenuError("Category not found", 404);

  const $set: Doc = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new MenuError("Category name is required.");
    const others = (await col.find({ _id: { $ne: _id } }, { projection: { [layout.cat.name]: 1 } }).toArray()) as Doc[];
    if (others.some((c) => str(c[layout.cat.name]).toLowerCase() === name.toLowerCase())) {
      throw new MenuError("A category with this name already exists.", 409);
    }
    $set[layout.cat.name] = name;
  }
  if (input.description !== undefined && layout.cat.description) $set[layout.cat.description] = input.description.trim();
  if (input.sortOrder !== undefined && layout.cat.sortOrder) $set[layout.cat.sortOrder] = input.sortOrder;
  if (input.isActive !== undefined && layout.cat.active) $set[layout.cat.active] = input.isActive;
  if (Object.keys($set).length === 0) return;
  stamp(layout, $set, false);
  await col.updateOne({ _id }, { $set });
}

async function flatDeleteCategory(conn: Conn, layout: FlatLayout, id: string) {
  const _id = toObjectId(id, "Category");
  const count = await conn
    .collection(layout.itemCollection)
    .countDocuments({ [layout.item.category]: categoryRef(layout, id) });
  if (count > 0) {
    throw new MenuError(
      `This category still has ${count} item${count === 1 ? "" : "s"}. Move or delete them first.`,
      409
    );
  }
  const res = await conn.collection(layout.catCollection).deleteOne({ _id });
  if (res.deletedCount === 0) throw new MenuError("Category not found", 404);
}

/* ------------------------------------------------------------------ */
/* Items                                                               */
/* ------------------------------------------------------------------ */

async function assertCategoryExists(conn: Conn, layout: FlatLayout, categoryId: string) {
  const found = await conn
    .collection(layout.catCollection)
    .findOne({ _id: toObjectId(categoryId, "Category") }, { projection: { _id: 1 } });
  if (!found) throw new MenuError("Category not found", 404);
}

async function flatCreateItem(conn: Conn, layout: FlatLayout, input: ItemInput) {
  const name = input.name?.trim();
  if (!name) throw new MenuError("Item name is required.");
  if (!input.categoryId) throw new MenuError("Choose a category.");
  if (input.price === undefined) throw new MenuError("Price is required.");
  await assertCategoryExists(conn, layout, input.categoryId);

  const col = conn.collection(layout.itemCollection);
  const dup = await col.findOne({
    [layout.item.category]: categoryRef(layout, input.categoryId),
    [layout.item.name]: { $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
  });
  if (dup) throw new MenuError("This category already has an item with that name.", 409);

  const doc: Doc = { ...layout.itemDefaults, [layout.item.name]: name };
  doc[layout.item.price] = validatePrice(input.price);
  doc[layout.item.category] = categoryRef(layout, input.categoryId);
  if (layout.item.description) doc[layout.item.description] = input.description?.trim() ?? "";
  if (layout.item.image) doc[layout.item.image] = input.image?.trim() ?? "";
  if (layout.item.available) doc[layout.item.available] = input.isAvailable ?? true;
  if (layout.item.sortOrder) doc[layout.item.sortOrder] = input.sortOrder ?? 0;
  if (layout.item.slug) doc[layout.item.slug] = await uniqueSlug(conn, layout.itemCollection, layout.item.slug, name);
  if (layout.item.optionsGrouped && layout.item.options) {
    doc[layout.item.options] = denormalizeOptions(input.optionGroups ?? []);
  } else if (layout.item.options) {
    doc[layout.item.options] = [];
  }
  stamp(layout, doc, true);

  const res = await col.insertOne(doc);
  return String(res.insertedId);
}

async function flatUpdateItem(conn: Conn, layout: FlatLayout, id: string, input: ItemInput) {
  const col = conn.collection(layout.itemCollection);
  const _id = toObjectId(id, "Item");
  const current = (await col.findOne({ _id })) as Doc | null;
  if (!current) throw new MenuError("Item not found", 404);

  const $set: Doc = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new MenuError("Item name is required.");
    $set[layout.item.name] = name;
  }
  if (input.price !== undefined) $set[layout.item.price] = validatePrice(input.price);
  if (input.description !== undefined && layout.item.description) $set[layout.item.description] = input.description.trim();
  if (input.image !== undefined && layout.item.image) $set[layout.item.image] = input.image.trim();
  if (input.isAvailable !== undefined && layout.item.available) $set[layout.item.available] = input.isAvailable;
  if (input.sortOrder !== undefined && layout.item.sortOrder) $set[layout.item.sortOrder] = input.sortOrder;
  if (input.categoryId !== undefined) {
    await assertCategoryExists(conn, layout, input.categoryId);
    $set[layout.item.category] = categoryRef(layout, input.categoryId);
  }
  if (input.optionGroups !== undefined && layout.item.optionsGrouped && layout.item.options) {
    $set[layout.item.options] = denormalizeOptions(input.optionGroups);
  }
  if (Object.keys($set).length === 0) return;
  stamp(layout, $set, false);
  await col.updateOne({ _id }, { $set });
}

async function flatDeleteItem(conn: Conn, layout: FlatLayout, id: string) {
  const res = await conn.collection(layout.itemCollection).deleteOne({ _id: toObjectId(id, "Item") });
  if (res.deletedCount === 0) throw new MenuError("Item not found", 404);
}

/* ------------------------------------------------------------------ */
/* Public API: dispatch on the detected layout                         */
/* ------------------------------------------------------------------ */

export function menuFeatures(layout: MenuLayout): MenuFeatures {
  if (layout.kind !== "flat") return driverFeatures(layout);
  return {
    description: !!layout.item.description,
    image: !!layout.item.image,
    availability: !!layout.item.available,
    categoryActive: !!layout.cat.active,
    categoryDescription: !!layout.cat.description,
    categorySort: !!layout.cat.sortOrder,
    optionGroups: layout.item.optionsGrouped,
    categoryFromItems: false,
  };
}

export async function readMenu(conn: Conn, layout: MenuLayout) {
  return layout.kind === "flat" ? flatReadMenu(conn, layout) : driverRead(conn, layout);
}
export async function createCategory(conn: Conn, layout: MenuLayout, input: CategoryInput) {
  return layout.kind === "flat" ? flatCreateCategory(conn, layout, input) : driverCreateCategory(conn, layout, input);
}
export async function updateCategory(conn: Conn, layout: MenuLayout, id: string, input: CategoryInput) {
  return layout.kind === "flat" ? flatUpdateCategory(conn, layout, id, input) : driverUpdateCategory(conn, layout, id, input);
}
export async function deleteCategory(conn: Conn, layout: MenuLayout, id: string) {
  return layout.kind === "flat" ? flatDeleteCategory(conn, layout, id) : driverDeleteCategory(conn, layout, id);
}
export async function createItem(conn: Conn, layout: MenuLayout, input: ItemInput) {
  return layout.kind === "flat" ? flatCreateItem(conn, layout, input) : driverCreateItem(conn, layout, input);
}
export async function updateItem(conn: Conn, layout: MenuLayout, id: string, input: ItemInput) {
  return layout.kind === "flat" ? flatUpdateItem(conn, layout, id, input) : driverUpdateItem(conn, layout, id, input);
}
export async function deleteItem(conn: Conn, layout: MenuLayout, id: string) {
  return layout.kind === "flat" ? flatDeleteItem(conn, layout, id) : driverDeleteItem(conn, layout, id);
}

/* ------------------------------------------------------------------ */
/* Copy a category (with its items) between restaurants                */
/* ------------------------------------------------------------------ */

export async function copyCategory(
  source: { conn: Conn; layout: MenuLayout },
  categoryId: string,
  target: { conn: Conn; layout: MenuLayout }
): Promise<CopyResult> {
  const { categories, items } = await readMenu(source.conn, source.layout);
  const srcCat = categories.find((c) => c.id === categoryId);
  if (!srcCat) throw new MenuError("Category not found", 404);

  const tgtMenu = await readMenu(target.conn, target.layout);
  const tgtCat = tgtMenu.categories.find((c) => c.name.toLowerCase() === srcCat.name.toLowerCase());
  let categoryCreated = false;
  let tgtCatId: string;
  if (tgtCat) {
    tgtCatId = tgtCat.id;
  } else {
    tgtCatId = await createCategory(target.conn, target.layout, {
      name: srcCat.name,
      description: srcCat.description,
      isActive: srcCat.isActive,
    });
    categoryCreated = true;
  }

  const existingNames = new Set(
    tgtMenu.items.filter((i) => i.categoryId === tgtCatId).map((i) => i.name.toLowerCase())
  );
  const sameOptionStyle = menuFeatures(source.layout).optionGroups && menuFeatures(target.layout).optionGroups;
  const copyAvailability = menuFeatures(target.layout).availability;

  let itemsCreated = 0;
  let itemsSkipped = 0;
  for (const it of items.filter((i) => i.categoryId === categoryId)) {
    if (existingNames.has(it.name.toLowerCase())) {
      itemsSkipped++;
      continue;
    }
    await createItem(target.conn, target.layout, {
      name: it.name,
      description: it.description,
      price: it.price,
      image: it.image,
      isAvailable: copyAvailability ? it.isAvailable : undefined,
      categoryId: tgtCatId,
      optionGroups: sameOptionStyle ? (it.optionGroups ?? []) : undefined,
    });
    itemsCreated++;
  }
  return { categoryCreated, itemsCreated, itemsSkipped };
}
