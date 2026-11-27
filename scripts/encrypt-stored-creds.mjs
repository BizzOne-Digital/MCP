// One-time migration: encrypts plain-text storedAdminPassword values in the sites collection.
// Usage: node scripts/encrypt-stored-creds.mjs   (reads .env.local; uses CREDS_ENCRYPTION_KEY or AUTH_SECRET)
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { createCipheriv, randomBytes, scryptSync } from "crypto";
import mongoose from "mongoose";

const __dirname = dirname(fileURLToPath(import.meta.url));
const env = readFileSync(resolve(__dirname, "..", ".env.local"), "utf8");
const get = (k) => env.match(new RegExp("^" + k + "=(.+)$", "m"))?.[1]?.trim();
const uri = get("MONGODB_URI");
const dbName = get("MCP_DB_NAME") || "master_control_panel";
const secret = get("CREDS_ENCRYPTION_KEY") || get("AUTH_SECRET");
if (!uri || !secret) {
  console.error("MONGODB_URI and AUTH_SECRET (or CREDS_ENCRYPTION_KEY) are required in .env.local");
  process.exit(1);
}

const key = scryptSync(secret, "mcp-stored-creds", 32);
function encrypt(plain) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return "enc:v1:" + [iv, c.getAuthTag(), data].map((b) => b.toString("base64")).join(":");
}

await mongoose.connect(uri, { dbName });
const col = mongoose.connection.collection("sites");
let done = 0;
for await (const doc of col.find({ storedAdminPassword: { $type: "string" } })) {
  if (doc.storedAdminPassword.startsWith("enc:v1:")) continue;
  await col.updateOne({ _id: doc._id }, { $set: { storedAdminPassword: encrypt(doc.storedAdminPassword) } });
  done += 1;
}
console.log("Encrypted", done, "stored password(s).");
await mongoose.disconnect();
