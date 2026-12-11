import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchManagement, searchCompanies, type LeadFilters, type RegisterCompany } from "./provider";
import { isRegisteredRole, pickContact, titleCase, toE164, type LeadRole } from "./roles";

// Delivers a lead purchase in chunks: each call claims the purchase for a
// short lease, pages through the segment from next_offset, skips companies
// already in the lead list (any campaign) and inserts new leads into the
// purchase's campaign until the ordered quantity is reached, the segment
// runs out or the time budget is spent. The browser calls it again until
// status is "completed" or "failed".

const CHUNK_BUDGET_MS = 20_000;
const LEASE_MS = 60_000;

export interface LeadPurchaseRow {
  id: string;
  campaign_id: string;
  quantity: number;
  unit_price_ore: number;
  total_ore: number;
  billed_ore: number;
  filters: LeadFilters;
  roles: LeadRole[];
  status: "pending" | "fulfilling" | "completed" | "failed";
  next_offset: number;
  delivered: number;
  skipped: number;
  error: string | null;
  billing_month: string;
  created_at: string;
}

export function buildLead(company: RegisterCompany, contact: ReturnType<typeof pickContact>, purchase: Pick<LeadPurchaseRow, "id" | "campaign_id">) {
  const cvr = String(company.cvr);
  const phone = toE164(company.phone);
  if (!phone) return null;
  const companyName = company.name ? titleCase(company.name) : `CVR ${cvr}`;
  const contactName = contact.askFor || !contact.name ? `Spørg efter: ${contact.title}` : contact.name;
  const details = [
    `CVR ${cvr}`,
    company.industry_text,
    [company.zipcode, company.city].filter(Boolean).join(" ") || null,
    company.employees != null && company.employees !== "" ? `${company.employees} ansatte` : null,
    contact.askFor ? `Spørg efter: ${contact.title}` : `${contact.title}: ${contact.name}`,
  ].filter(Boolean);
  return {
    company_name: companyName,
    contact_name: contactName,
    phone,
    email: company.email?.trim() || "",
    timezone: "Europe/Copenhagen",
    status: "pending" as const,
    source: "purchase",
    cvr,
    notes: details.join(" · "),
    campaign_id: purchase.campaign_id,
    lead_purchase_id: purchase.id,
  };
}

export async function fulfillLeadPurchase(db: SupabaseClient, id: string): Promise<LeadPurchaseRow> {
  const now = Date.now();
  const { data: claimed, error: claimError } = await db
    .from("lead_purchases")
    .update({ lease_until: new Date(now + LEASE_MS).toISOString(), status: "fulfilling" })
    .eq("id", id)
    .in("status", ["pending", "fulfilling"])
    .or(`lease_until.is.null,lease_until.lt.${new Date(now).toISOString()}`)
    .select("*")
    .maybeSingle();
  if (claimError) throw claimError;
  if (!claimed) return getPurchase(db, id); // finished, or another request is delivering it right now

  const purchase = claimed as LeadPurchaseRow;
  let { next_offset: offset, delivered, skipped } = purchase;
  const needsManagement = purchase.roles.some(isRegisteredRole);
  let exhausted = false;
  let failure: string | null = null;

  try {
    while (delivered < purchase.quantity && Date.now() - now < CHUNK_BUDGET_MS) {
      const { companies, fetched } = await searchCompanies(purchase.filters, offset, 100);
      if (fetched === 0) {
        exhausted = true;
        break;
      }
      const cvrs = companies.map((c) => String(c.cvr));
      const { data: existing, error: existingError } = await db.from("leads").select("cvr").in("cvr", cvrs);
      if (existingError) throw existingError;
      const known = new Set((existing ?? []).map((r: { cvr: string }) => r.cvr));

      const rows = [];
      for (const company of companies) {
        if (delivered + rows.length >= purchase.quantity) break;
        const cvr = String(company.cvr);
        if (known.has(cvr)) {
          skipped++;
          continue;
        }
        known.add(cvr);
        const management = needsManagement ? await fetchManagement(cvr) : [];
        const lead = buildLead(company, pickContact(management, purchase.roles), purchase);
        if (lead) rows.push(lead);
        else skipped++;
      }
      if (rows.length > 0) {
        const { data: inserted, error: insertError } = await db
          .from("leads")
          .upsert(rows, { onConflict: "cvr", ignoreDuplicates: true })
          .select("id");
        if (insertError) throw insertError;
        const count = inserted?.length ?? 0;
        skipped += rows.length - count;
        delivered += count;
      }
      // A purchase has its own offset, so a page cut short because the
      // order filled up never needs to be read again.
      offset += fetched;
      if (fetched < 100) {
        exhausted = true;
        break;
      }
    }
  } catch (err) {
    failure = err instanceof Error ? err.message : String(err);
  }

  const done = delivered >= purchase.quantity || exhausted;
  const update = {
    next_offset: offset,
    delivered,
    skipped,
    billed_ore: delivered * purchase.unit_price_ore,
    lease_until: null,
    status: failure && delivered === 0 && !done ? "failed" : done ? "completed" : "fulfilling",
    error: failure,
  };
  const { data: saved, error: saveError } = await db.from("lead_purchases").update(update).eq("id", id).select("*").single();
  if (saveError) throw saveError;
  return saved as LeadPurchaseRow;
}

export async function getPurchase(db: SupabaseClient, id: string): Promise<LeadPurchaseRow> {
  const { data, error } = await db.from("lead_purchases").select("*").eq("id", id).single();
  if (error) throw error;
  return data as LeadPurchaseRow;
}
