import type { MetadataRoute } from "next";

import { DEFAULT_LOCALE, LOCALES } from "@/lib/i18n/config";
import { siteUrl } from "@/lib/site/seo";

/**
 * Served at /sitemap.xml: every public page in each language, with the other
 * languages as alternates (the same hreflang set the pages carry). Signed-in
 * areas and sign-in pages are left out, as robots.txt keeps crawlers out of them.
 */
const PAGES = [
  "",
  "/umzug",
  "/reinigung",
  "/renovierung",
  "/entsorgung",
  "/leistungen",
  "/preise",
  "/warum-mon",
  "/ueber-uns",
  "/standorte",
  "/kundenstimmen",
  "/garantien",
  "/fuer-unternehmen",
  "/partner",
  "/jobs",
  "/ratgeber",
  "/faq",
  "/kontakt",
  "/rechner",
  "/impressum",
  "/datenschutz",
  "/agb",
  "/cookies",
] as const;

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return PAGES.flatMap((path) =>
    LOCALES.map((locale) => ({
      url: `${base}/${locale}${path}`,
      changeFrequency: path === "" ? ("weekly" as const) : ("monthly" as const),
      priority: path === "" ? 1 : path === "/rechner" ? 0.9 : 0.6,
      alternates: {
        languages: {
          ...Object.fromEntries(LOCALES.map((code) => [code, `${base}/${code}${path}`])),
          "x-default": `${base}/${DEFAULT_LOCALE}${path}`,
        },
      },
    })),
  );
}
