import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectMongoose, siteDb } from "@/lib/mongodb";
import { getSiteModel, type SiteConfig } from "@/models/site";
import { auditMenu, menuErrorResponse, writableMenuContext } from "@/lib/menu/context";
import { copyCategory, detectLayout, type CopyResult } from "@/lib/menu/adapter";

const schema = z.object({
  categoryId: z.string().min(1),
  targetSiteIds: z.array(z.string()).min(1).max(30),
});

type TargetOutcome =
  | ({ siteId: string; siteName: string; ok: true } & CopyResult)
  | { siteId: string; siteName: string; ok: false; error: string };

/** Copy one category (with its items) from this restaurant to several others. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const r = await writableMenuContext(id);
  if (r.error) return r.error;

  let body: z.infer<typeof schema>;
  try {
    body = schema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Choose a category and at least one restaurant." }, { status: 400 });
  }

  await connectMongoose();
  const results: TargetOutcome[] = [];
  for (const targetId of [...new Set(body.targetSiteIds)]) {
    if (!mongoose.isValidObjectId(targetId) || targetId === id) continue;
    const target = (await getSiteModel().findById(targetId).lean()) as SiteConfig | null;
    if (!target) continue;
    try {
      const conn = siteDb(target.databaseName);
      const detected = await detectLayout(conn, target.databaseName);
      if (!detected.ok) {
        results.push({ siteId: targetId, siteName: target.name, ok: false, error: detected.reason });
        continue;
      }
      const out = await copyCategory(
        { conn: r.ctx.conn, layout: r.ctx.layout },
        body.categoryId,
        { conn, layout: detected.layout }
      );
      results.push({ siteId: targetId, siteName: target.name, ok: true, ...out });
    } catch (err) {
      if (err instanceof Error && "status" in err && (err as { status: number }).status === 404) {
        return menuErrorResponse(err);
      }
      results.push({
        siteId: targetId,
        siteName: target.name,
        ok: false,
        error: err instanceof Error ? err.message : "Copy failed",
      });
    }
  }

  await auditMenu(r.ctx, "copy", "category", body.categoryId, {
    targets: results.map((x) => ({ site: x.siteName, ok: x.ok })),
  });
  return NextResponse.json({ results });
}
