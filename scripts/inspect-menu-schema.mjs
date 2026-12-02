// READ-ONLY. Prints the structure of one restaurant database so the central menu
// manager can be built against the real schema.
//
// Usage:  node scripts/inspect-menu-schema.mjs <databaseName>
//   e.g.  node scripts/inspect-menu-schema.mjs ono-poke-bar
//
// Reads MONGODB_URI from .env.local. Nothing is written and the connection string
// is never printed. For collections that look like menu data (categories, items,
// products, options...) it prints a short sample with values (menu names/prices are
// not personal data). For every other collection (orders, users, ...) it prints
// field NAMES AND TYPES ONLY, never values, so the output is safe to share.
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import mongoose from "mongoose";

const dbName = process.argv[2];
if (!dbName) {
  console.error("Usage: node scripts/inspect-menu-schema.mjs <databaseName>");
  process.exit(1);
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const env = readFileSync(resolve(__dirname, "..", ".env.local"), "utf8");
const uri = env.match(/^MONGODB_URI=(.+)$/m)?.[1]?.trim();
if (!uri) {
  console.error("MONGODB_URI not found in .env.local");
  process.exit(1);
}

const MENU_LIKE = /categor|menu|item|product|dish|food|option|addon|add-on|modifier|topping|size|variant|store|section|group/i;

function typeOf(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (v instanceof Date) return "date";
  if (v && typeof v === "object" && v._bsontype) return v._bsontype;
  return typeof v;
}

// Field paths + types only (no values), up to depth 3.
function shape(doc, prefix = "", depth = 0, out = {}) {
  for (const [k, v] of Object.entries(doc)) {
    const p = prefix ? `${prefix}.${k}` : k;
    const t = typeOf(v);
    out[p] = t;
    if (depth < 2) {
      if (t === "object") shape(v, p, depth + 1, out);
      else if (t === "array" && v.length && typeOf(v[0]) === "object") {
        shape(v[0], `${p}[]`, depth + 1, out);
      }
    }
  }
  return out;
}

function redactedSample(doc) {
  return JSON.parse(
    JSON.stringify(doc, (_k, v) => (typeof v === "string" && v.length > 80 ? v.slice(0, 80) + "…" : v))
  );
}

await mongoose.connect(uri, { dbName });
const db = mongoose.connection.db;
const cols = (await db.listCollections().toArray()).map((c) => c.name).sort();

console.log(`Database: ${dbName}`);
console.log(`Collections (${cols.length}): ${cols.join(", ")}\n`);

for (const name of cols) {
  const col = db.collection(name);
  const count = await col.estimatedDocumentCount();
  const menuLike = MENU_LIKE.test(name);
  console.log(`=== ${name}  (${count} docs)${menuLike ? "  [menu-like: sample values shown]" : ""}`);
  if (count === 0) {
    console.log("  (empty)\n");
    continue;
  }
  const sample = await col.findOne({});
  console.log("  fields:", JSON.stringify(shape(sample), null, 2).replace(/\n/g, "\n  "));
  const idx = await col.indexes();
  console.log("  indexes:", idx.map((i) => Object.keys(i.key).join("+")).join(", "));
  if (menuLike) {
    console.log("  sample:", JSON.stringify(redactedSample(sample), null, 2).slice(0, 2500).replace(/\n/g, "\n  "));
  }
  console.log();
}

await mongoose.disconnect();
