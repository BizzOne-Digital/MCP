// Connects restaurant databases to the MCP by adding them to the `sites` collection.
//
// Usage:
//   node scripts/add-restaurant-sites.mjs            (dry run: shows what would be added)
//   node scripts/add-restaurant-sites.mjs --apply    (adds the missing sites)
//
// Safe to re-run: a restaurant that is already connected (same database or slug) is skipped,
// existing records are never modified, and nothing is ever deleted. Reads MONGODB_URI (and
// MCP_DB_NAME) from .env.local; the connection string is never printed.
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import mongoose from "mongoose";

const apply = process.argv.includes("--apply");

// slug / display name -> database. Add a line here to connect another restaurant.
const RESTAURANTS = [
  { name: "burnaby-palace", slug: "burnaby-palace", databaseName: "burnaby-palace" },
  { name: "chans-garden", slug: "chans-garden", databaseName: "chans-garden-site" },
];

const __dirname = dirname(fileURLToPath(import.meta.url));
const env = readFileSync(resolve(__dirname, "..", ".env.local"), "utf8");
const uri = env.match(/^MONGODB_URI=(.+)$/m)?.[1]?.trim();
const controlDb = env.match(/^MCP_DB_NAME=(.+)$/m)?.[1]?.trim() || "master_control_panel";
if (!uri) {
  console.error("MONGODB_URI not found in .env.local");
  process.exit(1);
}

await mongoose.connect(uri, { dbName: controlDb });
const sites = mongoose.connection.collection("sites");
const existing = await sites.find({}).project({ slug: 1, databaseName: 1 }).toArray();
const haveSlug = new Set(existing.map((s) => s.slug));
const haveDb = new Set(existing.map((s) => s.databaseName));
const dbNames = new Set((await mongoose.connection.db.admin().listDatabases()).databases.map((d) => d.name));

console.log(apply ? "APPLY MODE" : "DRY RUN (nothing will be written)");
for (const r of RESTAURANTS) {
  if (haveDb.has(r.databaseName) || haveSlug.has(r.slug)) {
    console.log(`  skip   ${r.slug}: already connected`);
    continue;
  }
  if (!dbNames.has(r.databaseName)) {
    console.log(`  skip   ${r.slug}: database "${r.databaseName}" does not exist on this cluster`);
    continue;
  }
  const orders = await mongoose.connection.useDb(r.databaseName).collection("orders").estimatedDocumentCount();
  const now = new Date();
  const doc = {
    name: r.name,
    slug: r.slug,
    databaseName: r.databaseName,
    ordersCollection: "orders",
    orderDateField: "createdAt",
    paidStatusField: "paymentStatus",
    paidStatusValue: "paid",
    adminCollection: "users",
    adminEmailField: "email",
    adminPasswordField: "passwordHash",
    adminRoleField: "role",
    adminRoleValue: "admin",
    country: "United States",
    isActive: true,
    orderingEnabled: true,
    isArchived: false,
    createdAt: now,
    updatedAt: now,
    __v: 0,
  };
  if (!apply) {
    console.log(`  would add ${r.slug} -> db ${r.databaseName} (${orders} orders)`);
    continue;
  }
  await sites.insertOne(doc);
  console.log(`  added  ${r.slug} -> db ${r.databaseName} (${orders} orders)`);
}
await mongoose.disconnect();
