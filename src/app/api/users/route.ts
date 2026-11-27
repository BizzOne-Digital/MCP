import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { connectMongoose } from "@/lib/mongodb";
import { guard } from "@/lib/guard";
import { sanitizePermissions } from "@/lib/permissions";
import { publicUser } from "@/lib/public-user";
import { getMcpAdminModel } from "@/models/mcp-admin";

export async function GET() {
  const g = await guard("admin");
  if (g.error) return g.error;

  await connectMongoose();
  const docs = await getMcpAdminModel().find({}).sort({ createdAt: 1 }).lean();
  return NextResponse.json({
    users: docs.map(publicUser),
    currentEmail: g.user.email,
  });
}

const createSchema = z.object({
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
  email: z.string().trim().email(),
  password: z.string().min(8),
  permissions: z.record(z.string(), z.boolean()).optional(),
});

export async function POST(request: Request) {
  const g = await guard("admin");
  if (g.error) return g.error;

  let body: z.infer<typeof createSchema>;
  try {
    body = createSchema.parse(await request.json());
  } catch {
    return NextResponse.json(
      { error: "Enter first name, last name, a valid email and a password of 8+ characters." },
      { status: 400 }
    );
  }

  const permissions = sanitizePermissions(body.permissions);
  if (permissions.restaurantList) {
    const anyAction = Object.entries(permissions).some(
      ([k, v]) => k !== "dashboard" && k !== "restaurantList" && v
    );
    if (!anyAction) {
      return NextResponse.json(
        { error: "Select at least one Restaurant List action, or turn off Restaurant List access." },
        { status: 400 }
      );
    }
  }

  await connectMongoose();
  const email = body.email.toLowerCase();
  if (await getMcpAdminModel().exists({ email })) {
    return NextResponse.json({ error: "A user with this email already exists." }, { status: 409 });
  }

  const doc = await getMcpAdminModel().create({
    email,
    firstName: body.firstName,
    lastName: body.lastName,
    passwordHash: await bcrypt.hash(body.password, 12),
    role: "user",
    permissions,
  });

  return NextResponse.json({ user: publicUser(doc.toObject()) }, { status: 201 });
}
