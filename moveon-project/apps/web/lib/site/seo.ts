import type { Metadata } from "next";

import { DEFAULT_LOCALE, LOCALES, type Locale } from "@/lib/i18n/config";

/**
 * The site's public address, e.g. "https://moveongo.de", for canonical links,
 * hreflang and the sitemap. NEXT_PUBLIC_SITE_URL when set, else WEB_ORIGIN
 * (which the server's .env always has): without either every canonical link
 * would name localhost.
 */
export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || process.env.WEB_ORIGIN || "http://localhost:3200").replace(/\/$/, "");
}

/**
 * A page's own address and its versions in the other languages, for
 * `<link rel="canonical">` and `hreflang`. Every page names its own path:
 * a canonical pointing at the homepage would tell search engines that each
 * page is a copy of it, and only the homepage would be indexed.
 *
 * `path` is the route after the language, e.g. "/faq" ("" for the homepage).
 * The base (`siteUrl()`) comes from the layout's `metadataBase`.
 */
export function alternatesFor(locale: Locale, path: string): NonNullable<Metadata["alternates"]> {
  const clean = path === "/" ? "" : path;
  return {
    canonical: `/${locale}${clean}`,
    languages: {
      ...Object.fromEntries(LOCALES.map((code) => [code, `/${code}${clean}`])),
      "x-default": `/${DEFAULT_LOCALE}${clean}`,
    },
  };
}
