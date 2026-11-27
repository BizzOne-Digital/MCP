import { NextResponse } from "next/server";
import { guard } from "@/lib/guard";
import { listClusterDatabases } from "@/lib/list-databases";

export async function GET() {
  const g = await guard("admin");
  if (g.error) return g.error;
  try {
    const databases = await listClusterDatabases();
    return NextResponse.json({ databases });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to list databases";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
