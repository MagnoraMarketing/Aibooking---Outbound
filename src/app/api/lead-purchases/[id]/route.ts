import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createRouteHandlerClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { describeProviderError } from "@/lib/lead-purchase/provider";
import { fulfillLeadPurchase, getPurchase } from "@/lib/lead-purchase/service";

export const maxDuration = 60;

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  const supabase = (await createRouteHandlerClient()) as unknown as SupabaseClient;
  const { data, error } = await supabase.from("lead_purchases").select("*").eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(data);
}

// Delivers the next chunk of an order. The browser calls this until the
// order is completed or failed.
export async function POST(_request: Request, { params }: Context) {
  const { id } = await params;
  const supabase = (await createRouteHandlerClient()) as unknown as SupabaseClient;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const db = createServiceClient() as unknown as SupabaseClient;
  try {
    const current = await getPurchase(db, id);
    if (current.status === "completed" || current.status === "failed") return NextResponse.json(current);
    return NextResponse.json(await fulfillLeadPurchase(db, id));
  } catch (err) {
    const { message, status } = describeProviderError(err);
    return NextResponse.json({ error: message }, { status });
  }
}
