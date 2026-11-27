import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { connectMongoose } from "@/lib/mongodb";
import { guard } from "@/lib/guard";
import { sanitizePermissions } from "@/lib/permissions";
import { getMcpAdminModel } from "@/models/mcp-admin";
import { publicUser } from "@/lib/public-user";

const patchSchema = z.object({
  firstName: z.string().trim().min(1).optional(),
  lastName: z.string().trim().min(1).optional(),
  password: z.string().min(8).optional(),
  permissions: z.record(z.string(), z.boolean()).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const g = await guard("admin");
  if (g.error) return g.error;

  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  let body: z.infer<typeof patchSchema>;
  try {
    body = patchSchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid user data" }, { status: 400 });
  }

  await connectMongoose();
  const user = await getMcpAdminModel().findById(id);
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

  if (body.firstName) user.firstName = body.firstName;
  if (body.lastName) user.lastName = body.lastName;
  if (body.password) user.passwordHash = await bcrypt.hash(body.password, 12);

  if (body.permissions) {
    if (user.role !== "user") {
      return NextResponse.json(
        { error: "Admins always have full access." },
        { status: 400 }
      );
    }
    const permissions = sanitizePermissions(body.permissions);
    const anyAction = Object.entries(permissions).some(
      ([k, v]) => k !== "dashboard" && k !== "restaurantList" && v
    );
    if (permissions.restaurantList && !anyAction) {
      return NextResponse.json(
        { error: "Select at least one Restaurant List action, or turn off Restaurant List access." },
        { status: 400 }
      );
    }
    user.permissions = permissions;
  }

  await user.save();
  return NextResponse.json({ user: publicUser(user.toObject()) });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const g = await guard("admin");
  if (g.error) return g.error;

  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  await connectMongoose();
  const user = await getMcpAdminModel().findById(id);
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });
  if (user.role !== "user") {
    return NextResponse.json({ error: "Admin accounts cannot be deleted." }, { status: 400 });
  }

  await user.deleteOne();
  return NextResponse.json({ ok: true });
}
