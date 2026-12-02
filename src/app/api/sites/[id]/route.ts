import { NextResponse } from "next/server";
import { guard } from "@/lib/guard";
import { can } from "@/lib/permissions";
import mongoose from "mongoose";
import { z } from "zod";
import { connectMongoose } from "@/lib/mongodb";
import { slugFromName } from "@/lib/slug";
import { getSiteModel } from "@/models/site";

const patchSchema = z.object({
  name: z.string().min(1).optional(),
  databaseName: z.string().min(1).optional(),
  isActive: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  orderingEnabled: z.boolean().optional(),
  liveDate: z
    .string()
    .refine((v) => v === "" || !Number.isNaN(Date.parse(v)), "Invalid date")
    .optional(),
  dashboardUrl: z
    .string()
    .trim()
    .refine((v) => v === "" || (/^https?:\/\//i.test(v) && URL.canParse(v)), "Must be an http(s) URL")
    .optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const g = await guard("openRestaurantDashboard");
  if (g.error) return g.error;
  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: "Restaurant not found" }, { status: 404 });
  }
  await connectMongoose();
  const site = await getSiteModel().findById(id).lean();
  if (!site) return NextResponse.json({ error: "Restaurant not found" }, { status: 404 });
  return NextResponse.json({
    site: {
      _id: String(site._id),
      name: site.name,
      orderingEnabled: site.orderingEnabled !== false,
      isArchived: !!site.isArchived,
    },
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const g = await guard();
  if (g.error) return g.error;

  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: "Site not found" }, { status: 404 });
  }
  let body: z.infer<typeof patchSchema>;
  try {
    body = patchSchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid site data" }, { status: 400 });
  }

  if (Object.values(body).every((v) => v === undefined)) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  // Per-field permission checks.
  const denied =
    (body.orderingEnabled !== undefined && !can(g.user, "toggleOrderingStatus")) ||
    (body.isArchived === true && !can(g.user, "archiveRestaurant")) ||
    (body.isArchived === false && !can(g.user, "restoreArchived")) ||
    (body.liveDate !== undefined && !can(g.user, "markLocationLive")) ||
    ((body.name !== undefined ||
      body.databaseName !== undefined ||
      body.isActive !== undefined ||
      body.dashboardUrl !== undefined) &&
      g.user.role !== "admin");
  if (denied) {
    return NextResponse.json({ error: "You do not have permission to do this." }, { status: 403 });
  }

  await connectMongoose();
  const site = await getSiteModel().findById(id);
  if (!site) {
    return NextResponse.json({ error: "Site not found" }, { status: 404 });
  }

  if (body.name) {
    site.name = body.name;
    const slug = slugFromName(body.name);
    if (slug) site.slug = slug;
  }
  if (body.databaseName) {
    site.databaseName = body.databaseName.trim();
  }
  if (body.isActive !== undefined) {
    site.isActive = body.isActive;
  }
  if (body.orderingEnabled !== undefined) {
    site.orderingEnabled = body.orderingEnabled;
  }
  if (body.isArchived !== undefined) {
    site.isArchived = body.isArchived;
  }
  if (body.liveDate !== undefined) {
    site.liveDate = body.liveDate ? new Date(body.liveDate) : undefined;
  }
  if (body.dashboardUrl !== undefined) {
    site.dashboardUrl = body.dashboardUrl || undefined;
  }

  await site.save();
  return NextResponse.json({ site });
}
