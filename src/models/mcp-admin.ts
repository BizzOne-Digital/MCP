import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

const mcpAdminSchema = new Schema(
  {
    email: {
      type: String,
      default: "admin@mcp.local",
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: { type: String, required: true },
    firstName: { type: String, trim: true },
    lastName: { type: String, trim: true },
    // Accounts created before roles existed have no role and are treated as admins.
    role: { type: String, enum: ["admin", "user"], default: "admin" },
    permissions: { type: Schema.Types.Mixed },
  },
  { timestamps: true }
);

export type McpAdmin = InferSchemaType<typeof mcpAdminSchema>;

export function getMcpAdminModel(): Model<McpAdmin> {
  return (
    mongoose.models.McpAdmin ??
    mongoose.model<McpAdmin>("McpAdmin", mcpAdminSchema, "mcp_admins")
  );
}
