import mongoose from "mongoose";
import {
  MenuError,
  num,
  str,
  validatePrice,
  type CategoryInput,
  type Doc,
  type ItemInput,
  type MenuCategory,
  type MenuFeatures,
  type MenuItem,
} from "./types";

/**
 * Drivers for restaurant databases that do NOT use the usual categories + menuitems
 * collections. Each layout is detected from the data and verified; anything that does
 * not fit is reported as unsupported and never written to.
 *
 *  - "snapshot"      the whole menu is ONE document (categories[].items[])
 *                    e.g. buddy-house (menusnapshots), teacup-store (store_menus)
 *  - "category-docs" one document per category with the products embedded in it
 *                    e.g. golden-pearl
 *  - "split"         categories + products collections with string ids, plus a menu
 *                    snapshot document that mirrors them; both are kept in sync
 *                    e.g. food_store (Kingdom of Dumpling)
 */

type Conn = mongoose.Connection;
const ObjectId = mongoose.Types.ObjectId;

type Cursor = { sort(s: Doc): Cursor; limit(n: number): Cursor; toArray(): Promise<Doc[]> };
type Col = {
  find(f?: Doc, o?: Doc): Cursor;
  findOne(f?: Doc, o?: Doc): Promise<Doc | null>;
  insertOne(d: Doc): Promise<{ insertedId: unknown }>;
  updateOne(f: Doc, u: Doc, o?: Doc): Promise<{ matchedCount: number }>;
  updateMany(f: Doc, u: Doc, o?: Doc): Promise<{ matchedCount: number }>;
  deleteOne(f: Doc): Promise<{ deletedCount: number }>;
  countDocuments(f?: Doc): Promise<number>;
};
const col = (conn: Conn, name: string) => conn.collection(name) as unknown as Col;

export type SnapshotConfig = {
  collection: string;
  docId: unknown;
  root: "" | "data.";
  itemsField: "items" | "products";
  counters: boolean;
  hasUpdatedAt: boolean;
};

export type DriverLayout =
  | ({ kind: "snapshot" } & SnapshotConfig)
  | { kind: "category-docs"; hasTimestamps: boolean; hasVersion: boolean }
  | { kind: "split"; mirror: SnapshotConfig | null }
  | { kind: "string-category"; hasTimestamps: boolean; hasVersion: boolean };

type CatRec = { id: string; name: string; sortOrder: number };
type ItemRec = {
  id: string;
  catId: string;
  name: string;
  description: string;
  price: number;
  image: string;
  sortOrder: number;
  /** Only on layouts that have an availability flag. */
  isAvailable?: boolean;
};
type NewItem = Pick<ItemRec, "name" | "description" | "price" | "image" | "sortOrder" | "isAvailable">;
type ItemPatch = Partial<NewItem> & { newCatId?: string };

interface Primitive {
  list(): Promise<{ cats: CatRec[]; items: ItemRec[] }>;
  addCategory(name: string, sortOrder: number, forceId?: string): Promise<string>;
  patchCategory(id: string, p: { name?: string; sortOrder?: number }): Promise<void>;
  removeCategory(id: string): Promise<void>;
  addItem(catId: string, rec: NewItem, forceId?: string): Promise<string>;
  patchItem(id: string, catId: string, p: ItemPatch): Promise<void>;
  removeItem(id: string, catId: string): Promise<void>;
}

/** Ids on these sites are numeric strings; new ones continue the sequence. */
function nextNumericId(ids: Iterable<string>): string {
  const all = new Set<string>();
  let max = 0;
  for (const id of ids) {
    all.add(id);
    if (/^\d+$/.test(id)) max = Math.max(max, Number(id));
  }
  let n = max + 1;
  while (all.has(String(n))) n++;
  return String(n);
}

function toOid(id: string, what: string) {
  if (!ObjectId.isValid(id)) throw new MenuError(`${what} not found`, 404);
  return new ObjectId(id);
}

/* ------------------------------------------------------------------ */
/* snapshot                                                            */
/* ------------------------------------------------------------------ */

class SnapshotPrimitive implements Primitive {
  constructor(private conn: Conn, private cfg: SnapshotConfig) {}

  private get c() {
    return col(this.conn, this.cfg.collection);
  }
  private get filter(): Doc {
    return { _id: this.cfg.docId };
  }
  private get catsPath() {
    return `${this.cfg.root}categories`;
  }
  private itemsPath(): string {
    return `${this.catsPath}.$[c].${this.cfg.itemsField}`;
  }
  private async doc(): Promise<Doc> {
    const d = await this.c.findOne(this.filter);
    if (!d) throw new MenuError("This restaurant's menu data could not be found.", 404);
    return d;
  }
  private cats(doc: Doc): Doc[] {
    const v = this.cfg.root ? (doc.data as Doc | undefined)?.categories : doc.categories;
    return Array.isArray(v) ? (v as Doc[]) : [];
  }
  private items(cat: Doc): Doc[] {
    const v = cat[this.cfg.itemsField];
    return Array.isArray(v) ? (v as Doc[]) : [];
  }
  private allIds(doc: Doc): Set<string> {
    const ids = new Set<string>();
    for (const c of this.cats(doc)) {
      ids.add(String(c.id));
      for (const i of this.items(c)) ids.add(String(i.id));
    }
    return ids;
  }
  private touch($set: Doc) {
    if (this.cfg.hasUpdatedAt) $set.updatedAt = new Date();
  }
  private async apply(update: Doc, arrayFilters?: Doc[]) {
    const res = await this.c.updateOne(this.filter, update, arrayFilters ? { arrayFilters } : undefined);
    if (res.matchedCount === 0) throw new MenuError("This restaurant's menu data could not be found.", 404);
  }

  async list() {
    const doc = await this.doc();
    const cats: CatRec[] = [];
    const items: ItemRec[] = [];
    this.cats(doc).forEach((c, ci) => {
      const id = String(c.id);
      cats.push({ id, name: str(c.name), sortOrder: ci });
      this.items(c).forEach((it, ii) =>
        items.push({
          id: String(it.id),
          catId: id,
          name: str(it.name),
          description: str(it.description),
          price: num(it.price),
          image: str(it.image),
          sortOrder: ii,
        })
      );
    });
    return { cats, items };
  }

  async addCategory(name: string, _sortOrder: number, forceId?: string) {
    const doc = await this.doc();
    const ids = this.allIds(doc);
    if (forceId && ids.has(forceId)) return forceId;
    const id = forceId ?? nextNumericId(ids);
    const update: Doc = { $push: { [this.catsPath]: { id, name, image: "", [this.cfg.itemsField]: [] } } };
    if (this.cfg.counters) update.$inc = { categoryCount: 1 };
    const $set: Doc = {};
    this.touch($set);
    if (Object.keys($set).length) update.$set = $set;
    await this.apply(update);
    return id;
  }

  async patchCategory(id: string, p: { name?: string }) {
    if (p.name === undefined) return;
    const $set: Doc = { [`${this.catsPath}.$[c].name`]: p.name };
    this.touch($set);
    await this.apply({ $set }, [{ "c.id": id }]);
  }

  async removeCategory(id: string) {
    const update: Doc = { $pull: { [this.catsPath]: { id } } };
    if (this.cfg.counters) update.$inc = { categoryCount: -1 };
    const $set: Doc = {};
    this.touch($set);
    if (Object.keys($set).length) update.$set = $set;
    await this.apply(update);
  }

  async addItem(catId: string, rec: NewItem, forceId?: string) {
    const doc = await this.doc();
    const ids = this.allIds(doc);
    if (forceId && ids.has(forceId)) return forceId;
    const id = forceId ?? nextNumericId(ids);
    const update: Doc = {
      $push: {
        [this.itemsPath()]: { id, name: rec.name, description: rec.description, price: rec.price, image: rec.image },
      },
    };
    if (this.cfg.counters) update.$inc = { itemCount: 1 };
    const $set: Doc = {};
    this.touch($set);
    if (Object.keys($set).length) update.$set = $set;
    await this.apply(update, [{ "c.id": catId }]);
    return id;
  }

  async patchItem(id: string, catId: string, p: ItemPatch) {
    const fields: Doc = {};
    for (const k of ["name", "description", "price", "image"] as const) {
      if (p[k] !== undefined) fields[k] = p[k];
    }
    if (p.newCatId && p.newCatId !== catId) {
      const doc = await this.doc();
      const cat = this.cats(doc).find((c) => String(c.id) === catId);
      const current = cat ? this.items(cat).find((i) => String(i.id) === id) : undefined;
      if (!current) throw new MenuError("Item not found", 404);
      const moved = { ...current, ...fields };
      const $set: Doc = {};
      this.touch($set);
      // Add to the new category first, then remove from the old one, so a failure never loses the item.
      await this.apply(
        { $push: { [this.itemsPath()]: moved }, ...(Object.keys($set).length ? { $set } : {}) },
        [{ "c.id": p.newCatId }]
      );
      await this.apply({ $pull: { [this.itemsPath()]: { id } } }, [{ "c.id": catId }]);
      return;
    }
    const $set: Doc = {};
    for (const [k, v] of Object.entries(fields)) $set[`${this.itemsPath()}.$[i].${k}`] = v;
    if (Object.keys($set).length === 0) return;
    this.touch($set);
    await this.apply({ $set }, [{ "c.id": catId }, { "i.id": id }]);
  }

  async removeItem(id: string, catId: string) {
    const update: Doc = { $pull: { [this.itemsPath()]: { id } } };
    if (this.cfg.counters) update.$inc = { itemCount: -1 };
    const $set: Doc = {};
    this.touch($set);
    if (Object.keys($set).length) update.$set = $set;
    await this.apply(update, [{ "c.id": catId }]);
  }
}

/* ------------------------------------------------------------------ */
/* category-docs (products embedded in each category document)         */
/* ------------------------------------------------------------------ */

class CategoryDocPrimitive implements Primitive {
  constructor(private conn: Conn, private cfg: { hasTimestamps: boolean; hasVersion: boolean }) {}

  private get c() {
    return col(this.conn, "categories");
  }
  private touch($set: Doc) {
    if (this.cfg.hasTimestamps) $set.updatedAt = new Date();
  }
  private productsOf(cat: Doc): Doc[] {
    return Array.isArray(cat.products) ? (cat.products as Doc[]) : [];
  }
  /** externalId has a unique index on categories, so new ids must not collide with any existing one. */
  private async nextExternalId(): Promise<string> {
    const all = await this.c.find({}, { projection: { externalId: 1, "products.externalId": 1 } }).toArray();
    const ids: string[] = [];
    for (const cat of all) {
      ids.push(str(cat.externalId));
      for (const p of this.productsOf(cat)) ids.push(str(p.externalId));
    }
    return nextNumericId(ids);
  }

  async list() {
    const docs = await this.c.find({}).toArray();
    const cats: CatRec[] = [];
    const items: ItemRec[] = [];
    for (const cat of docs) {
      const id = String(cat._id);
      cats.push({ id, name: str(cat.name), sortOrder: num(cat.sortOrder) });
      this.productsOf(cat).forEach((p, i) =>
        items.push({
          id: String(p._id),
          catId: id,
          name: str(p.name),
          description: str(p.description),
          price: num(p.price),
          image: str(p.image),
          sortOrder: i,
        })
      );
    }
    return { cats, items };
  }

  async addCategory(name: string, sortOrder: number) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const doc: Doc = { externalId: await this.nextExternalId(), image: "", name, products: [], sortOrder };
      if (this.cfg.hasTimestamps) {
        const now = new Date();
        doc.createdAt = now;
        doc.updatedAt = now;
      }
      if (this.cfg.hasVersion) doc.__v = 0;
      try {
        return String((await this.c.insertOne(doc)).insertedId);
      } catch (err) {
        if ((err as { code?: number }).code === 11000) continue; // id raced with another writer; pick the next one
        throw err;
      }
    }
    throw new MenuError("Could not allocate a new category id. Please try again.", 409);
  }

  async patchCategory(id: string, p: { name?: string; sortOrder?: number }) {
    const $set: Doc = {};
    if (p.name !== undefined) $set.name = p.name;
    if (p.sortOrder !== undefined) $set.sortOrder = p.sortOrder;
    if (Object.keys($set).length === 0) return;
    this.touch($set);
    await this.c.updateOne({ _id: toOid(id, "Category") }, { $set });
  }

  async removeCategory(id: string) {
    await this.c.deleteOne({ _id: toOid(id, "Category") });
  }

  async addItem(catId: string, rec: NewItem) {
    const _id = new ObjectId();
    const product: Doc = {
      externalId: await this.nextExternalId(),
      name: rec.name,
      description: rec.description,
      price: rec.price,
      image: rec.image,
      _id,
    };
    const $set: Doc = {};
    this.touch($set);
    const res = await this.c.updateOne(
      { _id: toOid(catId, "Category") },
      { $push: { products: product }, ...(Object.keys($set).length ? { $set } : {}) }
    );
    if (res.matchedCount === 0) throw new MenuError("Category not found", 404);
    return String(_id);
  }

  async patchItem(id: string, catId: string, p: ItemPatch) {
    const itemOid = toOid(id, "Item");
    const fields: Doc = {};
    for (const k of ["name", "description", "price", "image"] as const) {
      if (p[k] !== undefined) fields[k] = p[k];
    }
    if (p.newCatId && p.newCatId !== catId) {
      const cat = await this.c.findOne({ _id: toOid(catId, "Category") });
      const current = cat ? this.productsOf(cat).find((x) => String(x._id) === id) : undefined;
      if (!current) throw new MenuError("Item not found", 404);
      const $set: Doc = {};
      this.touch($set);
      const into = await this.c.updateOne(
        { _id: toOid(p.newCatId, "Category") },
        { $push: { products: { ...current, ...fields } }, ...(Object.keys($set).length ? { $set } : {}) }
      );
      if (into.matchedCount === 0) throw new MenuError("Category not found", 404);
      await this.c.updateOne({ _id: toOid(catId, "Category") }, { $pull: { products: { _id: itemOid } } });
      return;
    }
    const $set: Doc = {};
    for (const [k, v] of Object.entries(fields)) $set[`products.$.${k}`] = v;
    if (Object.keys($set).length === 0) return;
    this.touch($set);
    await this.c.updateOne({ _id: toOid(catId, "Category"), "products._id": itemOid }, { $set });
  }

  async removeItem(id: string, catId: string) {
    const $set: Doc = {};
    this.touch($set);
    await this.c.updateOne(
      { _id: toOid(catId, "Category") },
      { $pull: { products: { _id: toOid(id, "Item") } }, ...(Object.keys($set).length ? { $set } : {}) }
    );
  }
}

/* ------------------------------------------------------------------ */
/* split (categories + products collections, mirrored snapshot)        */
/* ------------------------------------------------------------------ */

class SplitPrimitive implements Primitive {
  constructor(private conn: Conn, private mirror: SnapshotPrimitive | null) {}

  private get cats() {
    return col(this.conn, "categories");
  }
  private get prods() {
    return col(this.conn, "products");
  }
  /** The mirror is a copy of the same menu; a failure there must not undo a successful write. */
  private async sync(fn: (m: SnapshotPrimitive) => Promise<unknown>) {
    if (!this.mirror) return;
    try {
      await fn(this.mirror);
    } catch (err) {
      console.error("Menu mirror (store_config) sync failed:", err);
    }
  }

  async list() {
    const cs = await this.cats.find({}).toArray();
    const ps = await this.prods.find({}).toArray();
    return {
      cats: cs.map((c) => ({ id: String(c._id), name: str(c.name), sortOrder: num(c.sortOrder) })),
      items: ps.map((p) => ({
        id: String(p._id),
        catId: String(p.categoryId),
        name: str(p.name),
        description: str(p.description),
        price: num(p.price),
        image: str(p.image),
        sortOrder: num(p.sortOrder),
      })),
    };
  }

  private async newId(): Promise<string> {
    const cs = await this.cats.find({}, { projection: { _id: 1 } }).toArray();
    const ps = await this.prods.find({}, { projection: { _id: 1 } }).toArray();
    return nextNumericId([...cs, ...ps].map((d) => String(d._id)));
  }

  async addCategory(name: string, sortOrder: number) {
    const id = await this.newId();
    await this.cats.insertOne({ _id: id, name, image: "", sortOrder });
    await this.sync((m) => m.addCategory(name, sortOrder, id));
    return id;
  }

  async patchCategory(id: string, p: { name?: string; sortOrder?: number }) {
    const $set: Doc = {};
    if (p.name !== undefined) $set.name = p.name;
    if (p.sortOrder !== undefined) $set.sortOrder = p.sortOrder;
    if (Object.keys($set).length === 0) return;
    await this.cats.updateOne({ _id: id }, { $set });
    await this.sync((m) => m.patchCategory(id, { name: p.name }));
  }

  async removeCategory(id: string) {
    await this.cats.deleteOne({ _id: id });
    await this.sync((m) => m.removeCategory(id));
  }

  async addItem(catId: string, rec: NewItem) {
    const id = await this.newId();
    await this.prods.insertOne({
      _id: id,
      categoryId: catId,
      name: rec.name,
      description: rec.description,
      price: rec.price,
      image: rec.image,
      sortOrder: rec.sortOrder,
    });
    await this.sync((m) => m.addItem(catId, rec, id));
    return id;
  }

  async patchItem(id: string, catId: string, p: ItemPatch) {
    const $set: Doc = {};
    for (const k of ["name", "description", "price", "image", "sortOrder"] as const) {
      if (p[k] !== undefined) $set[k] = p[k];
    }
    if (p.newCatId && p.newCatId !== catId) $set.categoryId = p.newCatId;
    if (Object.keys($set).length === 0) return;
    await this.prods.updateOne({ _id: id }, { $set });
    await this.sync((m) => m.patchItem(id, catId, p));
  }

  async removeItem(id: string, catId: string) {
    await this.prods.deleteOne({ _id: id });
    await this.sync((m) => m.removeItem(id, catId));
  }
}

/* ------------------------------------------------------------------ */
/* string-category (menuitems only; category is a text field)          */
/* ------------------------------------------------------------------ */

/** A category's id is its name, URL-safe, so ids can travel in API paths. */
const encodeCat = (name: string) => Buffer.from(name, "utf8").toString("base64url");
function decodeCat(id: string): string | null {
  try {
    const name = Buffer.from(id, "base64url").toString("utf8");
    return name && encodeCat(name) === id ? name : null;
  } catch {
    return null;
  }
}

class StringCategoryPrimitive implements Primitive {
  constructor(private conn: Conn, private cfg: { hasTimestamps: boolean; hasVersion: boolean }) {}

  private get c() {
    return col(this.conn, "menuitems");
  }
  private touch($set: Doc) {
    if (this.cfg.hasTimestamps) $set.updatedAt = new Date();
  }

  async list() {
    const docs = await this.c.find({}).sort({ _id: 1 }).toArray();
    const order = new Map<string, number>();
    const items: ItemRec[] = [];
    docs.forEach((d, i) => {
      const name = str(d.category);
      if (!order.has(name)) order.set(name, order.size);
      items.push({
        id: String(d._id),
        catId: encodeCat(name),
        name: str(d.name),
        description: str(d.description),
        price: num(d.price),
        image: str(d.image),
        sortOrder: i,
        isAvailable: d.isAvailable !== false,
      });
    });
    const cats: CatRec[] = [...order.entries()].map(([name, sortOrder]) => ({ id: encodeCat(name), name, sortOrder }));
    return { cats, items };
  }

  // A category has no record of its own; it exists once an item uses it.
  async addCategory(name: string) {
    return encodeCat(name);
  }

  async patchCategory(id: string, p: { name?: string }) {
    const from = decodeCat(id);
    if (!from || p.name === undefined) return;
    const $set: Doc = { category: p.name };
    this.touch($set);
    await this.c.updateMany({ category: from }, { $set });
  }

  async removeCategory() {
    /* only reachable for a category with no items, which has no stored data */
  }

  async addItem(catId: string, rec: NewItem) {
    const category = decodeCat(catId);
    if (!category) throw new MenuError("Category not found", 404);
    const doc: Doc = {
      name: rec.name,
      description: rec.description,
      price: rec.price,
      category,
      image: rec.image,
      isAvailable: rec.isAvailable ?? true,
    };
    if (this.cfg.hasTimestamps) {
      const now = new Date();
      doc.createdAt = now;
      doc.updatedAt = now;
    }
    if (this.cfg.hasVersion) doc.__v = 0;
    try {
      return String((await this.c.insertOne(doc)).insertedId);
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        throw new MenuError("This category already has an item with that name.", 409);
      }
      throw err;
    }
  }

  async patchItem(id: string, _catId: string, p: ItemPatch) {
    const $set: Doc = {};
    for (const k of ["name", "description", "price", "image", "isAvailable"] as const) {
      if (p[k] !== undefined) $set[k] = p[k];
    }
    if (p.newCatId) {
      const category = decodeCat(p.newCatId);
      if (!category) throw new MenuError("Category not found", 404);
      $set.category = category;
    }
    if (Object.keys($set).length === 0) return;
    this.touch($set);
    try {
      await this.c.updateOne({ _id: toOid(id, "Item") }, { $set });
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        throw new MenuError("This category already has an item with that name.", 409);
      }
      throw err;
    }
  }

  async removeItem(id: string) {
    await this.c.deleteOne({ _id: toOid(id, "Item") });
  }
}

/* ------------------------------------------------------------------ */
/* Detection                                                           */
/* ------------------------------------------------------------------ */

function validSnapshotCats(v: unknown, itemsField: string): boolean {
  return (
    Array.isArray(v) &&
    (v as Doc[]).every(
      (c) =>
        typeof c.id === "string" &&
        typeof c.name === "string" &&
        Array.isArray(c[itemsField]) &&
        (c[itemsField] as Doc[]).every((i) => typeof i.id === "string" && typeof i.name === "string")
    )
  );
}

async function snapshotConfig(
  conn: Conn,
  collection: string,
  filter: Doc,
  itemsField: "items" | "products"
): Promise<SnapshotConfig | null> {
  const c = col(conn, collection);
  // Exactly one snapshot document; with several it is unclear which one the site serves.
  if ((await c.countDocuments(filter)) !== 1) return null;
  const doc = await c.findOne(filter);
  if (!doc) return null;
  const nested = (doc.data as Doc | undefined)?.categories;
  const root: "" | "data." = Array.isArray(nested) ? "data." : "";
  const cats = root ? nested : doc.categories;
  if (!validSnapshotCats(cats, itemsField)) return null;
  return {
    collection,
    docId: doc._id,
    root,
    itemsField,
    counters: typeof doc.categoryCount === "number" && typeof doc.itemCount === "number",
    hasUpdatedAt: doc.updatedAt instanceof Date,
  };
}

export async function detectDriverLayout(conn: Conn, names: Set<string>): Promise<DriverLayout | null> {
  // 0) menuitems only, category kept as text on each item
  if (names.has("menuitems") && !names.has("categories") && !names.has("menucategories")) {
    const items = await col(conn, "menuitems").find({}).limit(1000).toArray();
    const ok =
      items.length > 0 &&
      items.every(
        (i) =>
          typeof i.name === "string" &&
          typeof i.price === "number" &&
          typeof i.category === "string" &&
          i.category.trim() !== "" &&
          !/^[a-f0-9]{24}$/i.test(i.category)
      );
    if (ok) return { kind: "string-category", hasTimestamps: !!items[0].createdAt, hasVersion: "__v" in items[0] };
    return null;
  }

  // 1) categories + products with string ids
  if (names.has("categories") && names.has("products")) {
    const cs = await col(conn, "categories").find({}).toArray();
    const ps = await col(conn, "products").find({}).toArray();
    const catIds = new Set(cs.map((c) => c._id));
    if (
      cs.length > 0 &&
      ps.length > 0 &&
      cs.every((c) => typeof c._id === "string") &&
      ps.every((p) => typeof p._id === "string" && typeof p.categoryId === "string" && catIds.has(p.categoryId))
    ) {
      let mirror: SnapshotConfig | null = null;
      if (names.has("store_config")) {
        const m = await col(conn, "store_config").findOne({ key: "menu" });
        const mc = (m?.data as Doc | undefined)?.categories;
        if (m && validSnapshotCats(mc, "products")) {
          mirror = {
            collection: "store_config",
            docId: m._id,
            root: "data.",
            itemsField: "products",
            counters: false,
            hasUpdatedAt: m.updatedAt instanceof Date,
          };
        }
      }
      return { kind: "split", mirror };
    }
  }

  // 2) one snapshot document holding the whole menu
  for (const name of ["menusnapshots", "store_menus"]) {
    if (!names.has(name)) continue;
    const cfg = await snapshotConfig(conn, name, {}, "items");
    if (cfg) return { kind: "snapshot", ...cfg };
  }

  // 3) one document per category, products embedded
  if (names.has("categories")) {
    const cs = await col(conn, "categories").find({}).toArray();
    const ok =
      cs.length > 0 &&
      cs.every(
        (c) =>
          Array.isArray(c.products) &&
          typeof c.externalId === "string" &&
          (c.products as Doc[]).every(
            (p) => p._id instanceof ObjectId && typeof p.name === "string" && typeof p.externalId === "string"
          )
      );
    if (ok) {
      return { kind: "category-docs", hasTimestamps: !!cs[0].createdAt, hasVersion: "__v" in cs[0] };
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Shared operations (validation lives here, once)                     */
/* ------------------------------------------------------------------ */

/**
 * Writes to one restaurant's menu are applied one at a time. New ids are worked out from
 * the current menu, so two simultaneous edits could otherwise be given the same id.
 * (Per server instance, which matches how the app is deployed.)
 */
const writeTails = new Map<string, Promise<unknown>>();
function withLock<T>(conn: Conn, fn: () => Promise<T>): Promise<T> {
  const key = conn.name;
  const run = (writeTails.get(key) ?? Promise.resolve()).then(fn, fn);
  writeTails.set(
    key,
    run.then(
      () => undefined,
      () => undefined
    )
  );
  return run;
}

function primitiveFor(conn: Conn, layout: DriverLayout): Primitive {
  if (layout.kind === "snapshot") return new SnapshotPrimitive(conn, layout);
  if (layout.kind === "category-docs") return new CategoryDocPrimitive(conn, layout);
  if (layout.kind === "string-category") return new StringCategoryPrimitive(conn, layout);
  return new SplitPrimitive(conn, layout.mirror ? new SnapshotPrimitive(conn, layout.mirror) : null);
}

/** On layouts where categories live only on items, a brand-new category id is valid before any item uses it. */
function categoryKnown(layout: DriverLayout, cats: CatRec[], id: string): boolean {
  if (cats.some((c) => c.id === id)) return true;
  return layout.kind === "string-category" && decodeCat(id) !== null;
}

export function driverFeatures(layout: DriverLayout): MenuFeatures {
  return {
    description: true,
    image: true,
    availability: layout.kind === "string-category",
    categoryActive: false,
    categoryDescription: false,
    categorySort: layout.kind === "category-docs" || layout.kind === "split",
    optionGroups: false,
    categoryFromItems: layout.kind === "string-category",
  };
}

export async function driverRead(conn: Conn, layout: DriverLayout) {
  const { cats, items } = await primitiveFor(conn, layout).list();
  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.catId, (counts.get(i.catId) ?? 0) + 1);
  const categories: MenuCategory[] = cats
    .map((c) => ({
      id: c.id,
      name: c.name,
      description: "",
      sortOrder: c.sortOrder,
      isActive: true,
      itemCount: counts.get(c.id) ?? 0,
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const out: MenuItem[] = items
    .map((i) => ({
      id: i.id,
      name: i.name,
      description: i.description,
      price: i.price,
      categoryId: i.catId,
      image: i.image,
      isAvailable: i.isAvailable !== false,
      sortOrder: i.sortOrder,
      optionGroups: null,
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  return { categories, items: out };
}

export function driverCreateCategory(conn: Conn, layout: DriverLayout, input: CategoryInput) {
  return withLock(conn, () => runCreateCategory(conn, layout, input));
}

async function runCreateCategory(conn: Conn, layout: DriverLayout, input: CategoryInput) {
  const name = input.name?.trim();
  if (!name) throw new MenuError("Category name is required.");
  const p = primitiveFor(conn, layout);
  const { cats } = await p.list();
  if (cats.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
    throw new MenuError("A category with this name already exists.", 409);
  }
  const sortOrder = input.sortOrder ?? (cats.length ? Math.max(...cats.map((c) => c.sortOrder)) + 1 : 0);
  return p.addCategory(name, sortOrder);
}

export function driverUpdateCategory(conn: Conn, layout: DriverLayout, id: string, input: CategoryInput) {
  return withLock(conn, () => runUpdateCategory(conn, layout, id, input));
}

async function runUpdateCategory(conn: Conn, layout: DriverLayout, id: string, input: CategoryInput) {
  const p = primitiveFor(conn, layout);
  const { cats } = await p.list();
  if (!cats.some((c) => c.id === id)) throw new MenuError("Category not found", 404);
  const patch: { name?: string; sortOrder?: number } = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new MenuError("Category name is required.");
    if (cats.some((c) => c.id !== id && c.name.toLowerCase() === name.toLowerCase())) {
      throw new MenuError("A category with this name already exists.", 409);
    }
    patch.name = name;
  }
  if (input.sortOrder !== undefined && (layout.kind === "category-docs" || layout.kind === "split")) patch.sortOrder = input.sortOrder;
  await p.patchCategory(id, patch);
}

export function driverDeleteCategory(conn: Conn, layout: DriverLayout, id: string) {
  return withLock(conn, () => runDeleteCategory(conn, layout, id));
}

async function runDeleteCategory(conn: Conn, layout: DriverLayout, id: string) {
  const p = primitiveFor(conn, layout);
  const { cats, items } = await p.list();
  if (!cats.some((c) => c.id === id)) throw new MenuError("Category not found", 404);
  const count = items.filter((i) => i.catId === id).length;
  if (count > 0) {
    throw new MenuError(`This category still has ${count} item${count === 1 ? "" : "s"}. Move or delete them first.`, 409);
  }
  await p.removeCategory(id);
}

export function driverCreateItem(conn: Conn, layout: DriverLayout, input: ItemInput) {
  return withLock(conn, () => runCreateItem(conn, layout, input));
}

async function runCreateItem(conn: Conn, layout: DriverLayout, input: ItemInput) {
  const name = input.name?.trim();
  if (!name) throw new MenuError("Item name is required.");
  if (!input.categoryId) throw new MenuError("Choose a category.");
  if (input.price === undefined) throw new MenuError("Price is required.");
  const price = validatePrice(input.price);
  const p = primitiveFor(conn, layout);
  const { cats, items } = await p.list();
  if (!categoryKnown(layout, cats, input.categoryId)) throw new MenuError("Category not found", 404);
  const inCat = items.filter((i) => i.catId === input.categoryId);
  if (inCat.some((i) => i.name.toLowerCase() === name.toLowerCase())) {
    throw new MenuError("This category already has an item with that name.", 409);
  }
  const sortOrder = inCat.length ? Math.max(...inCat.map((i) => i.sortOrder)) + 1 : 0;
  return p.addItem(input.categoryId, {
    name,
    description: input.description?.trim() ?? "",
    price,
    image: input.image?.trim() ?? "",
    sortOrder,
    isAvailable: input.isAvailable,
  });
}

export function driverUpdateItem(conn: Conn, layout: DriverLayout, id: string, input: ItemInput) {
  return withLock(conn, () => runUpdateItem(conn, layout, id, input));
}

async function runUpdateItem(conn: Conn, layout: DriverLayout, id: string, input: ItemInput) {
  const p = primitiveFor(conn, layout);
  const { cats, items } = await p.list();
  const current = items.find((i) => i.id === id);
  if (!current) throw new MenuError("Item not found", 404);
  const patch: ItemPatch = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new MenuError("Item name is required.");
    patch.name = name;
  }
  if (input.price !== undefined) patch.price = validatePrice(input.price);
  if (input.description !== undefined) patch.description = input.description.trim();
  if (input.image !== undefined) patch.image = input.image.trim();
  if (input.isAvailable !== undefined && layout.kind === "string-category") patch.isAvailable = input.isAvailable;
  if (input.categoryId !== undefined && input.categoryId !== current.catId) {
    if (!categoryKnown(layout, cats, input.categoryId)) throw new MenuError("Category not found", 404);
    patch.newCatId = input.categoryId;
    const inNew = items.filter((i) => i.catId === input.categoryId);
    patch.sortOrder = inNew.length ? Math.max(...inNew.map((i) => i.sortOrder)) + 1 : 0;
  } else if (input.sortOrder !== undefined && layout.kind === "split") {
    patch.sortOrder = input.sortOrder;
  }
  await p.patchItem(id, current.catId, patch);
}

export function driverDeleteItem(conn: Conn, layout: DriverLayout, id: string) {
  return withLock(conn, () => runDeleteItem(conn, layout, id));
}

async function runDeleteItem(conn: Conn, layout: DriverLayout, id: string) {
  const p = primitiveFor(conn, layout);
  const { items } = await p.list();
  const current = items.find((i) => i.id === id);
  if (!current) throw new MenuError("Item not found", 404);
  await p.removeItem(id, current.catId);
}
