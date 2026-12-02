import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectMongoose, siteDb } from "@/lib/mongodb";
import { guard } from "@/lib/guard";
import type { SessionUser } from "@/lib/permissions";
import { getSiteModel, type SiteConfig } from "@/models/site";
import { detectLayout, MenuError, type MenuLayout } from "@/lib/menu/adapter";

export type MenuContext = {
  user: SessionUser;
  site: SiteConfig;
  conn: mongoose.Connection;
  /** Present only when the site's menu layout is supported for editing. */
  layout: MenuLayout | null;
  unsupportedReason: string | null;
};

/**
 * Common setup for every menu endpoint: permission check, site lookup, layout detection.
 * All menu access requires the "Open Restaurant Dashboard" permission (or admin).
 */
export async function menuContext(
  siteId: string
): Promise<{ error: NextResponse; ctx?: undefined } | { error?: undefined; ctx: MenuContext }> {
  const g = await guard("openRestaurantDashboard");
  if (g.error) return { error: g.error };

  if (!mongoose.isValidObjectId(siteId)) {
    return { error: NextResponse.json({ error: "Restaurant not found" }, { status: 404 }) };
  }
  await connectMongoose();
  const site = (await getSiteModel().findById(siteId).lean()) as SiteConfig | null;
  if (!site) {
    return { error: NextResponse.json({ error: "Restaurant not found" }, { status: 404 }) };
  }

  const conn = siteDb(site.databaseName);
  let layout: MenuLayout | null = null;
  let unsupportedReason: string | null = null;
  try {
    const detected = await detectLayout(conn, site.databaseName);
    if (detected.ok) layout = detected.layout;
    else unsupportedReason = detected.reason;
  } catch (err) {
    console.error("Menu layout detection failed:", err);
    unsupportedReason = "Could not read this restaurant's database.";
  }

  return { ctx: { user: g.user, site, conn, layout, unsupportedReason } };
}

/** Like menuContext but refuses sites whose menu layout is not supported. */
export async function writableMenuContext(
  siteId: string
): Promise<
  | { error: NextResponse; ctx?: undefined }
  | { error?: undefined; ctx: MenuContext & { layout: MenuLayout } }
> {
  const r = await menuContext(siteId);
  if (r.error) return r;
  if (!r.ctx.layout) {
    return {
      error: NextResponse.json(
        { error: r.ctx.unsupportedReason ?? "Menu editing is not supported for this restaurant.", unsupported: true },
        { status: 422 }
      ),
    };
  }
  return { ctx: r.ctx as MenuContext & { layout: MenuLayout } };
}

/** Who changed what, kept in the control panel database. */
export async function auditMenu(
  ctx: MenuContext,
  action: string,
  entity: string,
  entityId: string,
  detail?: Record<string, unknown>
) {
  try {
    await mongoose.connection.collection("menu_audit").insertOne({
      at: new Date(),
      user: ctx.user.email,
      siteId: String(ctx.site._id),
      siteName: ctx.site.name,
      action,
      entity,
      entityId,
      detail: detail ?? null,
    });
  } catch (err) {
    console.error("menu audit failed:", err);
  }
}

export function menuErrorResponse(err: unknown): NextResponse {
  if (err instanceof MenuError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  console.error("Menu API error:", err);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}
