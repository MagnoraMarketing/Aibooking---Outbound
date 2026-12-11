import { z } from "zod";
import { LEAD_MAX_QUANTITY, LEAD_MIN_QUANTITY } from "./pricing";
import { LEAD_ROLES } from "./roles";

const codeList = (pattern: RegExp) => z.array(z.string().trim().regex(pattern)).max(50).optional();

export const leadFiltersSchema = z
  .object({
    industry: codeList(/^\d{2,6}$/),
    regions: codeList(/^108[1-5]$/),
    zipcodes: codeList(/^\d{4}$/),
    employeesMin: z.number().int().min(0).max(100000).optional(),
    employeesMax: z.number().int().min(0).max(100000).optional(),
    q: z.string().trim().max(100).optional(),
  })
  .refine((f) => f.employeesMin == null || f.employeesMax == null || f.employeesMin <= f.employeesMax, {
    message: "Minimum employees is above maximum.",
  });

export const leadRolesSchema = z.array(z.enum(LEAD_ROLES)).min(1).max(LEAD_ROLES.length);

export const leadPreviewSchema = z.object({
  filters: leadFiltersSchema,
  quantity: z.number().int().min(LEAD_MIN_QUANTITY).max(LEAD_MAX_QUANTITY),
});

export const leadPurchaseSchema = leadPreviewSchema
  .extend({
    roles: leadRolesSchema,
    campaignId: z.string().uuid().optional(),
    campaignName: z.string().trim().min(1).max(100).optional(),
  })
  .refine((b) => Boolean(b.campaignId) !== Boolean(b.campaignName), {
    message: "Choose an existing campaign or name a new one.",
  });
