"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LEAD_MAX_QUANTITY, LEAD_MIN_QUANTITY, LEAD_PRICE_TIERS, formatKr, priceLeads } from "@/lib/lead-purchase/pricing";
import { LEAD_ROLES, REGISTERED_ROLES, type LeadRole } from "@/lib/lead-purchase/roles";

interface Campaign {
  id: string;
  name: string;
}

interface Purchase {
  id: string;
  status: "pending" | "fulfilling" | "completed" | "failed";
  quantity: number;
  delivered: number;
  skipped: number;
  billed_ore: number;
  error: string | null;
}

const NEW_CAMPAIGN = "__new__";

// Common segments as DB07 industry code prefixes.
const INDUSTRIES: { label: string; codes: string[] }[] = [
  { label: "All industries", codes: [] },
  { label: "Construction & trades", codes: ["41", "42", "43"] },
  { label: "Retail & webshops", codes: ["47"] },
  { label: "Wholesale", codes: ["46"] },
  { label: "Restaurants & cafés", codes: ["56"] },
  { label: "IT & software", codes: ["62", "63"] },
  { label: "Accounting, legal & consulting", codes: ["69", "70"] },
  { label: "Real estate", codes: ["68"] },
  { label: "Health & clinics", codes: ["86"] },
  { label: "Hairdressers & beauty", codes: ["9602"] },
  { label: "Transport & logistics", codes: ["49", "52"] },
  { label: "Manufacturing", codes: ["10", "25", "28", "31"] },
];

const REGIONS: { label: string; code: string }[] = [
  { label: "Capital Region (Hovedstaden)", code: "1084" },
  { label: "Zealand (Sjælland)", code: "1085" },
  { label: "Southern Denmark (Syddanmark)", code: "1083" },
  { label: "Central Jutland (Midtjylland)", code: "1082" },
  { label: "North Jutland (Nordjylland)", code: "1081" },
];

const ROLE_LABELS: Record<LeadRole, string> = {
  ceo: "CEO / managing director",
  chair: "Chair of the board",
  board: "Board member",
  cfo: "CFO / finance",
  hr: "HR",
  sales: "Head of sales",
  marketing: "Marketing",
  it: "IT",
};

function splitCodes(value: string): string[] {
  return value
    .split(/[\s,;]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

async function postJson<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`);
  return data as T;
}

interface LeadPurchaseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelivered: () => void;
}

export function LeadPurchaseDialog({ open, onOpenChange, onDelivered }: LeadPurchaseDialogProps) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [campaignId, setCampaignId] = useState<string>(NEW_CAMPAIGN);
  const [campaignName, setCampaignName] = useState("");
  const [industry, setIndustry] = useState("0");
  const [extraCodes, setExtraCodes] = useState("");
  const [regions, setRegions] = useState<string[]>([]);
  const [zipcodes, setZipcodes] = useState("");
  const [employeesMin, setEmployeesMin] = useState("");
  const [employeesMax, setEmployeesMax] = useState("");
  const [roles, setRoles] = useState<LeadRole[]>(["ceo"]);
  const [quantity, setQuantity] = useState(String(LEAD_MIN_QUANTITY));
  const [available, setAvailable] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [purchase, setPurchase] = useState<Purchase | null>(null);

  useEffect(() => {
    if (!open) return;
    fetch("/api/campaigns")
      .then((r) => (r.ok ? r.json() : []))
      .then((list: Campaign[]) => {
        setCampaigns(list);
        if (list.length > 0) setCampaignId((current) => (current === NEW_CAMPAIGN ? list[0]!.id : current));
      })
      .catch(() => setCampaigns([]));
  }, [open]);

  const qty = Number(quantity);
  const price = useMemo(() => {
    try {
      return priceLeads(qty);
    } catch {
      return null;
    }
  }, [qty]);

  const filters = useMemo(() => {
    const preset = INDUSTRIES[Number(industry)]?.codes ?? [];
    const codes = Array.from(new Set([...preset, ...splitCodes(extraCodes)]));
    return {
      industry: codes.length ? codes : undefined,
      regions: regions.length ? regions : undefined,
      zipcodes: splitCodes(zipcodes).length ? splitCodes(zipcodes) : undefined,
      employeesMin: employeesMin === "" ? undefined : Number(employeesMin),
      employeesMax: employeesMax === "" ? undefined : Number(employeesMax),
    };
  }, [industry, extraCodes, regions, zipcodes, employeesMin, employeesMax]);

  // A changed segment needs a new count.
  useEffect(() => setAvailable(null), [filters]);

  const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  const checkSegment = async () => {
    if (!price) return;
    setBusy(true);
    setError(null);
    try {
      const res = await postJson<{ available: number }>("/api/lead-purchases/preview", { filters, quantity: qty });
      setAvailable(res.available);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const buy = async () => {
    if (!price) return;
    setBusy(true);
    setError(null);
    try {
      const body = {
        filters,
        roles,
        quantity: qty,
        ...(campaignId === NEW_CAMPAIGN ? { campaignName: campaignName.trim() } : { campaignId }),
      };
      let current = await postJson<Purchase>("/api/lead-purchases", body);
      setPurchase(current);
      let stalled = 0;
      while (current.status === "fulfilling" || current.status === "pending") {
        const before = current.delivered;
        current = await postJson<Purchase>(`/api/lead-purchases/${current.id}`);
        setPurchase(current);
        stalled = current.delivered === before ? stalled + 1 : 0;
        if (stalled >= 3) throw new Error(current.error ?? "Delivery stopped. Try again later; nothing more is billed.");
      }
      if (current.status === "failed") throw new Error(current.error ?? "The order failed. Nothing was billed.");
      onDelivered();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      onDelivered();
    } finally {
      setBusy(false);
    }
  };

  const close = (next: boolean) => {
    if (busy) return;
    if (!next) {
      setPurchase(null);
      setError(null);
    }
    onOpenChange(next);
  };

  const campaignReady = campaignId !== NEW_CAMPAIGN || campaignName.trim().length > 0;
  const canBuy = Boolean(price) && roles.length > 0 && campaignReady && available !== null && available >= qty && !busy;
  const askForOnly = roles.every((r) => !REGISTERED_ROLES.includes(r));

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Buy leads</DialogTitle>
          <DialogDescription>
            Segmented Danish companies from the company register, delivered straight into a campaign. Minimum {LEAD_MIN_QUANTITY} leads per
            order. Marketing-protected companies and companies already in your lead list are never included.
          </DialogDescription>
        </DialogHeader>

        {purchase ? (
          <div className="space-y-3 py-2">
            <p className="text-sm">
              Delivered <strong>{purchase.delivered}</strong> of {purchase.quantity} leads
              {purchase.skipped > 0 ? ` (${purchase.skipped} skipped as duplicates or without a usable number)` : ""}.
            </p>
            <div className="h-2 w-full rounded bg-muted">
              <div
                className="h-2 rounded bg-primary transition-all"
                style={{ width: `${Math.min(100, (purchase.delivered / purchase.quantity) * 100)}%` }}
              />
            </div>
            <p className="text-sm text-muted-foreground">
              {purchase.status === "completed"
                ? `Done. Billed this month: ${formatKr(purchase.billed_ore)} (only delivered leads are billed).`
                : busy
                  ? "Delivering…"
                  : ""}
            </p>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
        ) : (
          <div className="grid gap-4 py-2">
            <div className="grid gap-2">
              <Label>Campaign</Label>
              <Select value={campaignId} onValueChange={setCampaignId}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose campaign" />
                </SelectTrigger>
                <SelectContent>
                  {campaigns.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                  <SelectItem value={NEW_CAMPAIGN}>+ New campaign</SelectItem>
                </SelectContent>
              </Select>
              {campaignId === NEW_CAMPAIGN && (
                <Input placeholder="Campaign name, e.g. Trades – Zealand Q1" value={campaignName} onChange={(e) => setCampaignName(e.target.value)} />
              )}
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label>Industry</Label>
                <Select value={industry} onValueChange={setIndustry}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {INDUSTRIES.map((i, idx) => (
                      <SelectItem key={i.label} value={String(idx)}>
                        {i.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>Extra industry codes (DB07)</Label>
                <Input placeholder="e.g. 4322, 7111" value={extraCodes} onChange={(e) => setExtraCodes(e.target.value)} />
              </div>
            </div>

            <div className="grid gap-2">
              <Label>Regions (none = all of Denmark)</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {REGIONS.map((r) => (
                  <label key={r.code} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={regions.includes(r.code)} onCheckedChange={() => setRegions((list) => toggle(list, r.code))} />
                    {r.label}
                  </label>
                ))}
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              <div className="grid gap-2">
                <Label>Postcodes</Label>
                <Input placeholder="e.g. 4000, 4100" value={zipcodes} onChange={(e) => setZipcodes(e.target.value)} />
              </div>
              <div className="grid gap-2">
                <Label>Employees from</Label>
                <Input type="number" min={0} value={employeesMin} onChange={(e) => setEmployeesMin(e.target.value)} />
              </div>
              <div className="grid gap-2">
                <Label>Employees to</Label>
                <Input type="number" min={0} value={employeesMax} onChange={(e) => setEmployeesMax(e.target.value)} />
              </div>
            </div>

            <div className="grid gap-2">
              <Label>Contact person (first match is used)</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {LEAD_ROLES.map((r) => (
                  <label key={r} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={roles.includes(r)} onCheckedChange={() => setRoles((list) => toggle(list, r))} />
                    {ROLE_LABELS[r]}
                    {!REGISTERED_ROLES.includes(r) && <span className="text-xs text-muted-foreground">(ask for)</span>}
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                The register names the CEO, chair and board members. CFO, HR, sales, marketing and IT are not registered: those leads get the
                company&apos;s number and a note saying who to ask for.
                {askForOnly && roles.length > 0 ? " None of the chosen roles can be named, so every lead will be an “ask for”." : ""}
              </p>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 sm:items-end">
              <div className="grid gap-2">
                <Label>Number of leads</Label>
                <Input
                  type="number"
                  min={LEAD_MIN_QUANTITY}
                  max={LEAD_MAX_QUANTITY}
                  step={100}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                />
              </div>
              <div className="text-sm">
                {price ? (
                  <>
                    <div>
                      {formatKr(price.unitPriceOre)} per lead · <strong>{formatKr(price.totalOre)}</strong>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {LEAD_PRICE_TIERS.slice()
                        .reverse()
                        .map((t) => `${t.from}+: ${formatKr(t.unitPriceOre)}`)
                        .join(" · ")}{" "}
                      · billed monthly, delivered leads only
                    </div>
                  </>
                ) : (
                  <span className="text-destructive">
                    Order {LEAD_MIN_QUANTITY}–{LEAD_MAX_QUANTITY} leads.
                  </span>
                )}
              </div>
            </div>

            {available !== null && (
              <p className={`text-sm ${available >= qty ? "text-muted-foreground" : "text-destructive"}`}>
                {available.toLocaleString("da-DK")} companies match this segment
                {available < qty ? " – widen the segment or order fewer leads." : "."}
              </p>
            )}
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
        )}

        <DialogFooter>
          {purchase ? (
            <Button onClick={() => close(false)} disabled={busy}>
              Close
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={checkSegment} disabled={!price || busy}>
                Check segment
              </Button>
              <Button onClick={buy} disabled={!canBuy}>
                {price ? `Buy ${qty} leads · ${formatKr(price.totalOre)}` : "Buy leads"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
