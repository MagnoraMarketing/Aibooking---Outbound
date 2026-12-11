// Who a bought lead is addressed to. The company register only holds the
// management it is legally required to: the executive board (direktion),
// the board of directors and owners. A CEO/managing director, the chair or
// a board member can therefore be named. Roles the register does not hold
// (CFO, HR, sales, marketing, IT) come with the company's own number and a
// note saying who to ask for — never an invented name.

export const LEAD_ROLES = ["ceo", "chair", "board", "cfo", "hr", "sales", "marketing", "it"] as const;
export type LeadRole = (typeof LEAD_ROLES)[number];

export const REGISTERED_ROLES: readonly LeadRole[] = ["ceo", "chair", "board"];

export function isRegisteredRole(role: LeadRole): boolean {
  return REGISTERED_ROLES.includes(role);
}

// Danish titles, used in the lead's name/notes the caller sees.
export const ROLE_TITLES_DA: Record<LeadRole, string> = {
  ceo: "Direktør (CEO)",
  chair: "Bestyrelsesformand",
  board: "Bestyrelsesmedlem",
  cfo: "Økonomiansvarlig (CFO)",
  hr: "HR-ansvarlig",
  sales: "Salgschef",
  marketing: "Marketingansvarlig",
  it: "IT-ansvarlig",
};

export interface ManagementEntry {
  name: string | null;
  function: string | null;
  organisation: string | null;
  unit_type?: string | null;
}

// Register functions that count as each named role.
const FUNCTION_MATCH: Partial<Record<LeadRole, RegExp>> = {
  ceo: /^(ADM\.?\s*DIR|ADMINISTRERENDE DIREKTØR|DIREKTØR|DIREKTION)/i,
  chair: /^FORMAND/i,
  board: /^(BESTYRELSESMEDLEM|NÆSTFORMAND|FORMAND)/i,
};

export interface LeadContact {
  role: LeadRole;
  name: string | null;
  title: string;
  askFor: boolean;
}

// The first role on the order that the company has a person for, in the
// order the customer put them. A role the register cannot hold falls back
// to "ask for" with the title only. If none of the chosen roles can be
// named, the first chosen role is used as an "ask for".
export function pickContact(management: readonly ManagementEntry[], roles: readonly LeadRole[]): LeadContact {
  const people = management.filter((m) => m.name && (m.unit_type == null || m.unit_type === "PERSON"));
  for (const role of roles) {
    const pattern = FUNCTION_MATCH[role];
    if (!pattern) continue;
    const match = people.find((m) => pattern.test((m.function ?? "").trim()));
    if (match && match.name) return { role, name: titleCase(match.name), title: ROLE_TITLES_DA[role], askFor: false };
  }
  const first = roles[0] ?? "ceo";
  return { role: first, name: null, title: ROLE_TITLES_DA[first], askFor: true };
}

export function titleCase(name: string): string {
  if (name !== name.toUpperCase()) return name.trim();
  return name
    .toLowerCase()
    .split(/(\s|-)/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("")
    .trim();
}

// Danish numbers in the register are 8 digits without a prefix.
export function toE164(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d+]/g, "");
  if (/^\+\d{8,15}$/.test(digits)) return digits;
  if (/^0045\d{8}$/.test(digits)) return `+${digits.slice(2)}`;
  if (/^45\d{8}$/.test(digits)) return `+${digits}`;
  if (/^\d{8}$/.test(digits)) return `+45${digits}`;
  return null;
}
