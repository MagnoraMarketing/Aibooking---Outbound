import { describe, expect, it } from "@jest/globals";
import { priceLeads, leadUnitPriceOre } from "../pricing";
import { pickContact, toE164 } from "../roles";
import { buildLead } from "../service";
import { searchParams } from "../provider";

describe("lead pricing", () => {
  it("uses the tier for the order size", () => {
    expect(priceLeads(100)).toEqual({ quantity: 100, unitPriceOre: 200, totalOre: 20000 });
    expect(priceLeads(999).unitPriceOre).toBe(200);
    expect(priceLeads(1000)).toEqual({ quantity: 1000, unitPriceOre: 150, totalOre: 150000 });
    expect(priceLeads(1999).unitPriceOre).toBe(150);
    expect(priceLeads(2000)).toEqual({ quantity: 2000, unitPriceOre: 100, totalOre: 200000 });
    expect(leadUnitPriceOre(5000)).toBe(100);
  });

  it("refuses orders under 100 or over 10,000", () => {
    expect(() => priceLeads(99)).toThrow(RangeError);
    expect(() => priceLeads(10001)).toThrow(RangeError);
    expect(() => priceLeads(150.5)).toThrow(RangeError);
  });
});

describe("contact person", () => {
  const management = [
    { name: "JENS PEDER HANSEN", function: "DIREKTØR", organisation: "Direktion", unit_type: "PERSON" },
    { name: "Mette Holm", function: "FORMAND", organisation: "Bestyrelse", unit_type: "PERSON" },
    { name: "Holding ApS", function: "BESTYRELSESMEDLEM", organisation: "Bestyrelse", unit_type: "VIRKSOMHED" },
  ];

  it("names the first chosen role the register holds", () => {
    expect(pickContact(management, ["ceo"])).toMatchObject({ name: "Jens Peder Hansen", askFor: false });
    expect(pickContact(management, ["chair", "ceo"])).toMatchObject({ name: "Mette Holm", role: "chair" });
  });

  it("never invents a name for roles outside the register", () => {
    expect(pickContact(management, ["cfo", "hr"])).toMatchObject({ role: "cfo", name: null, askFor: true });
    expect(pickContact([], ["ceo"])).toMatchObject({ name: null, askFor: true });
  });

  it("normalises Danish phone numbers", () => {
    expect(toE164("12 34 56 78")).toBe("+4512345678");
    expect(toE164("004512345678")).toBe("+4512345678");
    expect(toE164("+4512345678")).toBe("+4512345678");
    expect(toE164("123")).toBeNull();
  });
});

describe("building a lead", () => {
  const company = {
    cvr: 12345678,
    name: "NORDVEST BYG APS",
    phone: "12345678",
    email: null,
    city: "Roskilde",
    zipcode: "4000",
    industry_text: "Tømrerforretninger",
    employees: 12,
    ad_protected: false,
  };

  it("puts an ask-for note in the contact name and keeps email empty", () => {
    const lead = buildLead(company, pickContact([], ["hr"]), { id: "p1", campaign_id: "c1" });
    expect(lead).toMatchObject({
      company_name: "Nordvest Byg Aps",
      contact_name: "Spørg efter: HR-ansvarlig",
      phone: "+4512345678",
      email: "",
      cvr: "12345678",
      source: "purchase",
      campaign_id: "c1",
      lead_purchase_id: "p1",
    });
    expect(lead?.notes).toContain("CVR 12345678");
  });

  it("skips companies without a usable number", () => {
    expect(buildLead({ ...company, phone: "12" }, pickContact([], ["ceo"]), { id: "p1", campaign_id: "c1" })).toBeNull();
  });
});

describe("segment search", () => {
  it("always excludes marketing-protected and inactive companies", () => {
    expect(searchParams({ industry: ["43"] })).toMatchObject({ industry_list: "43", status: "aktiv", has_phone: true, ad_protected: false });
  });
});
