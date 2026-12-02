import { NextResponse } from "next/server";
import { auditMenu, menuErrorResponse, writableMenuContext } from "@/lib/menu/context";
import { deleteItem, updateItem } from "@/lib/menu/adapter";
import { itemPatchSchema } from "@/lib/menu/schemas";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; iid: string }> }
) {
  const { id, iid } = await context.params;
  const r = await writableMenuContext(id);
  if (r.error) return r.error;

  let body;
  try {
    body = itemPatchSchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid item data." }, { status: 400 });
  }

  try {
    await updateItem(r.ctx.conn, r.ctx.layout, iid, body);
    await auditMenu(r.ctx, "update", "item", iid, {
      fields: Object.keys(body),
      ...(body.price !== undefined ? { price: body.price } : {}),
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return menuErrorResponse(err);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; iid: string }> }
) {
  const { id, iid } = await context.params;
  const r = await writableMenuContext(id);
  if (r.error) return r.error;

  try {
    await deleteItem(r.ctx.conn, r.ctx.layout, iid);
    await auditMenu(r.ctx, "delete", "item", iid);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return menuErrorResponse(err);
  }
}
