import { NextResponse } from "next/server";
import { z } from "zod";
import { connectMongoose } from "@/lib/mongodb";
import { guard } from "@/lib/guard";
import { getMcpAdminModel } from "@/models/mcp-admin";
import { getGlobalSettings, getMcpSettingsModel } from "@/models/mcp-settings";

export async function GET() {
  const g = await guard();
  if (g.error) return g.error;

  await connectMongoose();
  const [admin, settings] = await Promise.all([
    getMcpAdminModel().findOne({ email: g.user.email }).lean(),
    getGlobalSettings(),
  ]);
  return NextResponse.json({
    email: g.user.email,
    role: g.user.role,
    permissions: g.user.permissions,
    firstName: admin?.firstName ?? "",
    lastName: admin?.lastName ?? "",
    timezone: settings.timezone,
    currency: settings.currency,
  });
}

const patchSchema = z.object({
  timezone: z
    .string()
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat(undefined, { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "Invalid timezone")
    .optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
});

export async function PATCH(request: Request) {
  const g = await guard();
  if (g.error) return g.error;

  let body: z.infer<typeof patchSchema>;
  try {
    body = patchSchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid data" }, { status: 400 });
  }

  await connectMongoose();
  await getGlobalSettings();
  const settings = await getMcpSettingsModel().findOneAndUpdate(
    { key: "global" },
    {
      $set: {
        ...(body.timezone ? { timezone: body.timezone } : {}),
        ...(body.currency ? { currency: body.currency } : {}),
      },
    },
    { new: true }
  );

  return NextResponse.json({
    timezone: settings?.timezone ?? "Asia/Karachi",
    currency: settings?.currency ?? "USD",
  });
}
