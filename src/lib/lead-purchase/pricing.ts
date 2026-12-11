// Prices for bought leads. One price per lead for the whole order, set by
// the order's size: 100–999 leads at 2 kr., 1,000–1,999 at 1.50 kr. and
// 2,000 or more at 1 kr. An order is at least 100 leads. Orders are billed
// together per calendar month (see billing_month on lead_purchases), and
// only the leads actually delivered are billed.

export const LEAD_MIN_QUANTITY = 100;
export const LEAD_MAX_QUANTITY = 10_000;

export const LEAD_PRICE_TIERS: readonly { from: number; unitPriceOre: number }[] = [
  { from: 2000, unitPriceOre: 100 },
  { from: 1000, unitPriceOre: 150 },
  { from: LEAD_MIN_QUANTITY, unitPriceOre: 200 },
];

export interface LeadPrice {
  quantity: number;
  unitPriceOre: number;
  totalOre: number;
}

export function leadUnitPriceOre(quantity: number): number {
  const tier = LEAD_PRICE_TIERS.find((t) => quantity >= t.from);
  return tier ? tier.unitPriceOre : 200;
}

export function priceLeads(quantity: number): LeadPrice {
  if (!Number.isInteger(quantity) || quantity < LEAD_MIN_QUANTITY) {
    throw new RangeError(`At least ${LEAD_MIN_QUANTITY} leads per order.`);
  }
  if (quantity > LEAD_MAX_QUANTITY) {
    throw new RangeError(`At most ${LEAD_MAX_QUANTITY} leads per order.`);
  }
  const unitPriceOre = leadUnitPriceOre(quantity);
  return { quantity, unitPriceOre, totalOre: unitPriceOre * quantity };
}

export function formatKr(ore: number): string {
  return `${(ore / 100).toLocaleString("da-DK", { minimumFractionDigits: ore % 100 ? 2 : 0, maximumFractionDigits: 2 })} kr.`;
}
