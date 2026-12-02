import { NextResponse } from "next/server";
import { z } from "zod";
import { auditMenu, menuErrorResponse, writableMenuContext } from "@/lib/menu/context";
import { deleteCategory, updateCategory } from "@/lib/menu/adapter";

const schema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(500).optional(),
  sortOrder: z.number().int().min(0).max(100000).optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; cid: string }> }
) {
  const { id, cid } = await context.params;
  const r = await writableMenuContext(id);
  if (r.error) return r.error;

  let body: z.infer<typeof schema>;
  try {
    body = schema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid category data." }, { status: 400 });
  }

  try {
    await updateCategory(r.ctx.conn, r.ctx.layout, cid, body);
    await auditMenu(r.ctx, "update", "category", cid, body);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return menuErrorResponse(err);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; cid: string }> }
) {
  const { id, cid } = await context.params;
  const r = await writableMenuContext(id);
  if (r.error) return r.error;

  try {
    await deleteCategory(r.ctx.conn, r.ctx.layout, cid);
    await auditMenu(r.ctx, "delete", "category", cid);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return menuErrorResponse(err);
  }
}
