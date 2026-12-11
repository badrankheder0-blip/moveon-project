import { z } from "zod";

export const datevParams = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Expected a month as YYYY-MM."),
  revenueAccount: z.string().regex(/^\d{4,8}$/).optional(),
  consultant: z.string().regex(/^\d{1,7}$/).optional(),
  client: z.string().regex(/^\d{1,5}$/).optional(),
  format: z.enum(["csv", "xlsx"]).optional(),
  lang: z.enum(["de", "en", "ar", "tr"]).optional(),
});

export function datevPayload(params: z.infer<typeof datevParams>): Record<string, string> {
  const { format, lang, ...filters } = params;
  return Object.fromEntries(Object.entries({
    ...filters,
    ...(format === "xlsx" ? { format, lang: lang ?? "de" } : {}),
  }).filter(([, value]) => value !== undefined)) as Record<string, string>;
}
