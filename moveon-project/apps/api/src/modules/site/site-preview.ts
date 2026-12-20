import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { deriveHintSecret } from "@mon/auth";
import { env } from "@mon/config";
import { db, schema } from "@mon/db";
import { and, eq } from "drizzle-orm";

import { parseContentRef, type BlockLocale } from "./site-content.js";
import { companyValues, fillCompanyTokens } from "./company-tokens.js";

const { contentBlocks, configDrafts } = schema;

export const PREVIEW_TTL_SECONDS = 8 * 60 * 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function previewKey(): Buffer {
  const secret = env.JWT_HINT_SECRET ?? deriveHintSecret(env.JWT_ACCESS_SECRET);
  return createHash("sha256").update(`mon:site-preview:v1:${secret}`).digest();
}

export function signPreviewToken(userId: string): { token: string; expiresAt: string } {
  const exp = Math.floor(Date.now() / 1000) + PREVIEW_TTL_SECONDS;
  const body = Buffer.from(JSON.stringify({ sub: userId, exp })).toString("base64url");
  const signature = createHmac("sha256", previewKey()).update(`v1.${body}`).digest("base64url");
  return { token: `v1.${body}.${signature}`, expiresAt: new Date(exp * 1000).toISOString() };
}

export function verifyPreviewToken(token: string): { sub: string; exp: number } | null {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1" || !parts[1] || !parts[2]) return null;
  const expected = createHmac("sha256", previewKey()).update(`v1.${parts[1]}`).digest();
  const given = Buffer.from(parts[2], "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { sub?: unknown; exp?: unknown };
    if (typeof claims.sub !== "string" || !UUID.test(claims.sub) || typeof claims.exp !== "number") return null;
    if (claims.exp * 1000 <= Date.now()) return null;
    return { sub: claims.sub, exp: claims.exp };
  } catch {
    return null;
  }
}

export interface PreviewContent {
  locale: BlockLocale;
  sections: Record<string, Record<string, string>>;
  kinds: Record<string, Record<string, string>>;
  edited: string[];
}

const itemTemplate = (slot: string) => slot.replace(/\.\d+\./, ".1.");

export async function previewContent(locale: BlockLocale): Promise<PreviewContent> {
  const rows = await db
    .select({ section: contentBlocks.section, slot: contentBlocks.slot, value: contentBlocks.value, kind: contentBlocks.kind })
    .from(contentBlocks)
    .where(and(eq(contentBlocks.locale, locale), eq(contentBlocks.isPublished, true)));
  const drafts = await db.select({ ref: configDrafts.ref, value: configDrafts.value }).from(configDrafts).where(eq(configDrafts.domain, "content"));

  const sections: Record<string, Record<string, string>> = {};
  const kinds: Record<string, Record<string, string>> = {};
  for (const row of rows) {
    (sections[row.section] ??= {})[row.slot] = row.value;
    (kinds[row.section] ??= {})[row.slot] = row.kind;
  }

  const parsed = drafts
    .map((draft) => ({ ref: parseContentRef(draft.ref), value: draft.value }))
    .filter((draft): draft is { ref: NonNullable<ReturnType<typeof parseContentRef>>; value: unknown } => draft.ref !== null)
    .filter((draft) => draft.ref.locale === "*" || draft.ref.locale === locale)
    .sort((a, b) => (a.ref.locale === "*" ? 0 : 1) - (b.ref.locale === "*" ? 0 : 1));

  const edited = new Set<string>();
  for (const { ref, value } of parsed) {
    const copy = (sections[ref.section] ??= {});
    const types = (kinds[ref.section] ??= {});
    copy[ref.slot] = value === null || value === undefined ? "" : String(value);
    types[ref.slot] ??= types[itemTemplate(ref.slot)] ?? "text";
    edited.add(`${ref.section}|${ref.slot}`);
  }

  fillCompanyTokens(sections, await companyValues(), locale);
  return { locale, sections, kinds, edited: [...edited] };
}
