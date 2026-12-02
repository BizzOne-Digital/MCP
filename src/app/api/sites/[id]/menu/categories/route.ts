import { NextResponse } from "next/server";
import { z } from "zod";
import { auditMenu, menuErrorResponse, writableMenuContext } from "@/lib/menu/context";
import { createCategory } from "@/lib/menu/adapter";

const schema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(500).optional(),
  isActive: z.boolean().optional(),
});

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
    return NextResponse.json({ error: "Enter a category name." }, { status: 400 });
  }

  try {
    const newId = await createCategory(r.ctx.conn, r.ctx.layout, body);
    await auditMenu(r.ctx, "create", "category", newId, { name: body.name });
    return NextResponse.json({ id: newId }, { status: 201 });
  } catch (err) {
    return menuErrorResponse(err);
  }
}
