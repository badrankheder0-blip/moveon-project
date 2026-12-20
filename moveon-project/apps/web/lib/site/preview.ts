import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import {
  cookies,
  draftMode,
  type UnsafeUnwrappedCookies,
  type UnsafeUnwrappedDraftMode,
} from "next/headers";
import { cache } from "react";

import { markable, markValue } from "./live-markers";

export const PREVIEW_COOKIE = "mon_preview";

function previewKey(): Buffer | null {
  const secret = process.env.JWT_HINT_SECRET;
  return secret ? createHash("sha256").update(`mon:site-preview:v1:${secret}`).digest() : null;
}

export function previewTokenExpiry(token: string): number | null {
  const key = previewKey();
  const parts = token.split(".");
  if (!key || parts.length !== 3 || parts[0] !== "v1" || !parts[1] || !parts[2]) return null;
  const expected = createHmac("sha256", key).update(`v1.${parts[1]}`).digest();
  const given = Buffer.from(parts[2], "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { exp?: unknown };
    return typeof claims.exp === "number" && claims.exp * 1000 > Date.now() ? claims.exp : null;
  } catch {
    return null;
  }
}

interface PreviewPayload {
  sections: Record<string, Record<string, string>>;
  kinds: Record<string, Record<string, string>>;
  edited: string[];
}

export interface Preview {
  sections: Record<string, Record<string, string>>;
  images: Record<string, string[]>;
  edited: string[];
}

function previewToken(): string | null {
  try {
    if (!(draftMode() as unknown as UnsafeUnwrappedDraftMode).isEnabled) return null;
    return (cookies() as unknown as UnsafeUnwrappedCookies).get(PREVIEW_COOKIE)?.value ?? null;
  } catch {
    return null;
  }
}

export function previewEnabled(): boolean {
  try {
    return (draftMode() as unknown as UnsafeUnwrappedDraftMode).isEnabled;
  } catch {
    return false;
  }
}

export const readPreview = cache(async (locale: string): Promise<Preview | null> => {
  const token = previewToken();
  if (!token) return null;
  const base = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
  const response = await fetch(`${base}/api/site/preview/content?locale=${encodeURIComponent(locale)}`, {
    headers: { "x-mon-preview": token },
    cache: "no-store",
  }).catch(() => null);
  if (!response?.ok) return null;
  const data = (await response.json()) as PreviewPayload;

  const sections: Record<string, Record<string, string>> = {};
  const images: Record<string, string[]> = {};
  for (const [section, copy] of Object.entries(data.sections)) {
    const kinds = data.kinds[section] ?? {};
    const out: Record<string, string> = {};
    for (const [slot, value] of Object.entries(copy)) {
      const kind = kinds[slot] ?? "text";
      out[slot] = markable(slot, kind) ? markValue(section, slot, value) : value;
      if ((kind === "image" || kind === "video") && value.trim()) (images[value.trim()] ??= []).push(`${section}|${slot}`);
    }
    sections[section] = out;
  }
  return { sections, images, edited: data.edited };
});
