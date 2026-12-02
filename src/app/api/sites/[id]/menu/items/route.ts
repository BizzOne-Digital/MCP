import { NextResponse } from "next/server";
import { auditMenu, menuErrorResponse, writableMenuContext } from "@/lib/menu/context";
import { createItem } from "@/lib/menu/adapter";
import { itemSchema } from "@/lib/menu/schemas";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const r = await writableMenuContext(id);
  if (r.error) return r.error;

  let body;
  try {
    body = itemSchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Enter a name, a category and a valid price." }, { status: 400 });
  }

  try {
    const newId = await createItem(r.ctx.conn, r.ctx.layout, body);
    await auditMenu(r.ctx, "create", "item", newId, { name: body.name, price: body.price });
    return NextResponse.json({ id: newId }, { status: 201 });
  } catch (err) {
    return menuErrorResponse(err);
  }
}
