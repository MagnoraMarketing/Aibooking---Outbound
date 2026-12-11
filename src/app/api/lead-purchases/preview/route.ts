import { NextResponse } from "next/server";
import { priceLeads } from "@/lib/lead-purchase/pricing";
import { countCompanies, describeProviderError } from "@/lib/lead-purchase/provider";
import { leadPreviewSchema } from "@/lib/lead-purchase/schema";

// How many companies match the segment and what the order would cost.
export async function POST(request: Request) {
  const parsed = leadPreviewSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  }
  const price = priceLeads(parsed.data.quantity);
  try {
    const available = await countCompanies(parsed.data.filters);
    return NextResponse.json({ available, ...price });
  } catch (err) {
    const { message, status } = describeProviderError(err);
    return NextResponse.json({ error: message, ...price }, { status });
  }
}
