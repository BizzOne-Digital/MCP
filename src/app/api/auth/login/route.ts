import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { createSessionToken, FALLBACK_ADMIN_EMAIL, setSessionCookie } from "@/lib/auth";
import { env } from "@/lib/env";
import { connectMongoose } from "@/lib/mongodb";
import { clearRateLimit, clientIp, rateLimit, tooManyRequests } from "@/lib/rate-limit";
import { getMcpAdminModel } from "@/models/mcp-admin";

const bodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

/** Returns the canonical account email on success, null otherwise. */
async function verifyLogin(email: string, password: string): Promise<string | null> {
  const normalized = email.toLowerCase().trim();
  await connectMongoose();
  const admin = await getMcpAdminModel().findOne({ email: normalized });
  if (admin?.passwordHash) {
    return (await bcrypt.compare(password, admin.passwordHash)) ? admin.email : null;
  }
  try {
    return normalized === FALLBACK_ADMIN_EMAIL && password === env.mcpPassword()
      ? normalized
      : null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const ip = clientIp(request);
  const emailKey = `login:${ip}:${body.email.toLowerCase().trim()}`;
  const ipLimit = rateLimit(`login-ip:${ip}`, 30, 15 * 60_000);
  const emailLimit = rateLimit(emailKey, 8, 15 * 60_000);
  if (!ipLimit.ok || !emailLimit.ok) {
    return tooManyRequests(Math.max(ipLimit.retryAfterSec, emailLimit.retryAfterSec));
  }

  const accountEmail = await verifyLogin(body.email, body.password);
  if (!accountEmail) {
    return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  }

  clearRateLimit(emailKey);
  const token = await createSessionToken(accountEmail);
  await setSessionCookie(token);
  return NextResponse.json({ ok: true });
}
