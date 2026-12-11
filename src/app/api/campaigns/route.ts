import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createRouteHandlerClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = (await createRouteHandlerClient()) as unknown as SupabaseClient;
  const { data, error } = await supabase.from("campaigns").select("id, name, created_at").order("name");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

const createSchema = z.object({ name: z.string().trim().min(1).max(100) });

export async function POST(request: Request) {
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "A campaign needs a name." }, { status: 400 });
  const supabase = (await createRouteHandlerClient()) as unknown as SupabaseClient;
  const { data, error } = await supabase.from("campaigns").insert({ name: parsed.data.name }).select("id, name, created_at").single();
  if (error) {
    const status = error.code === "23505" ? 409 : 500;
    return NextResponse.json({ error: status === 409 ? "A campaign with that name already exists." : error.message }, { status });
  }
  return NextResponse.json(data, { status: 201 });
}
