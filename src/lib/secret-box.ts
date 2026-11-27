import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";
import { env } from "@/lib/env";

// AES-256-GCM encryption for restaurant admin passwords stored in MongoDB.
// Key: CREDS_ENCRYPTION_KEY if set (recommended), otherwise derived from AUTH_SECRET.
const PREFIX = "enc:v1:";
let cachedKey: Buffer | null = null;

function key(): Buffer {
  if (!cachedKey) {
    const secret = process.env.CREDS_ENCRYPTION_KEY || env.authSecret();
    cachedKey = scryptSync(secret, "mcp-stored-creds", 32);
  }
  return cachedKey;
}

export function isEncrypted(value: string): boolean {
  return value.startsWith(PREFIX);
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + [iv, tag, data].map((b) => b.toString("base64")).join(":");
}

/** Returns undefined if the value cannot be decrypted (wrong key / corrupted). */
export function decryptSecret(value: string): string | undefined {
  // Legacy rows saved before encryption was added are plain text.
  if (!isEncrypted(value)) return value;
  try {
    const [iv, tag, data] = value
      .slice(PREFIX.length)
      .split(":")
      .map((p) => Buffer.from(p, "base64"));
    const decipher = createDecipheriv("aes-256-gcm", key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return undefined;
  }
}
