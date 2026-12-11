import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createRouteHandlerClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { priceLeads } from "@/lib/lead-purchase/pricing";
import { countCompanies, describeProviderError } from "@/lib/lead-purchase/provider";
import { leadPurchaseSchema } from "@/lib/lead-purchase/schema";
import { fulfillLeadPurchase } from "@/lib/lead-purchase/service";

export const maxDuration = 60;

// This month's purchases and what they add up to. Purchases are billed per
// calendar month, for the leads actually delivered.
export async function GET() {
  const supabase = (await createRouteHandlerClient()) as unknown as SupabaseClient;
  const { data, error } = await supabase
    .from("lead_purchases")
    .select("id, campaign_id, quantity, unit_price_ore, total_ore, billed_ore, status, delivered, skipped, billing_month, created_at, campaigns(name)")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const parsed = leadPurchaseSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  }
  const supabase = (await createRouteHandlerClient()) as unknown as SupabaseClient;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { filters, roles, quantity, campaignId, campaignName } = parsed.data;
  const price = priceLeads(quantity);

  try {
    const available = await countCompanies(filters);
    if (available < quantity) {
      return NextResponse.json(
        { error: `Only ${available} companies match this segment. Widen it or order fewer leads.`, available },
        { status: 409 }
      );
    }
  } catch (err) {
    const { message, status } = describeProviderError(err);
    return NextResponse.json({ error: message }, { status });
  }

  const db = createServiceClient() as unknown as SupabaseClient;
  let campaign = campaignId;
  if (!campaign) {
    const { data, error } = await db
      .from("campaigns")
      .upsert({ name: campaignName }, { onConflict: "name" })
      .select("id")
      .single();
    if (error || !data) return NextResponse.json({ error: error?.message ?? "Could not create the campaign." }, { status: 500 });
    campaign = (data as { id: string }).id;
  }

  const { data: purchase, error } = await db
    .from("lead_purchases")
    .insert({
      campaign_id: campaign,
      quantity,
      unit_price_ore: price.unitPriceOre,
      total_ore: price.totalOre,
      filters,
      roles,
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !purchase) return NextResponse.json({ error: error?.message ?? "Could not create the order." }, { status: 500 });

  try {
    const result = await fulfillLeadPurchase(db, (purchase as { id: string }).id);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const { message, status } = describeProviderError(err);
    return NextResponse.json({ error: message, id: (purchase as { id: string }).id }, { status });
  }
}
