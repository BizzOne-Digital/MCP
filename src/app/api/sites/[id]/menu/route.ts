import { NextResponse } from "next/server";
import { menuContext, menuErrorResponse } from "@/lib/menu/context";
import { readMenu } from "@/lib/menu/adapter";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const r = await menuContext(id);
  if (r.error) return r.error;
  const { site, conn, layout, unsupportedReason } = r.ctx;

  const base = {
    site: { id: String(site._id), name: site.name },
    supported: !!layout,
    reason: unsupportedReason,
  };
  if (!layout) {
    return NextResponse.json({ ...base, categories: [], items: [], features: null });
  }

  try {
    const { categories, items } = await readMenu(conn, layout);
    return NextResponse.json({
      ...base,
      categories,
      items,
      features: {
        description: !!layout.item.description,
        image: !!layout.item.image,
        availability: !!layout.item.available,
        categoryActive: !!layout.cat.active,
        categoryDescription: !!layout.cat.description,
        categorySort: !!layout.cat.sortOrder,
        optionGroups: layout.item.optionsGrouped,
      },
    });
  } catch (err) {
    return menuErrorResponse(err);
  }
}
