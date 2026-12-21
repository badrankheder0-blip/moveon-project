import type { MetadataRoute } from "next";

import { pageCopy } from "@/app/components/mon/blocks/content";
import { guidesOf, serviceGuidesOf } from "@/app/components/mon/blocks/guides";
import { DEFAULT_LOCALE, LOCALES } from "@/lib/i18n/config";
import { siteUrl } from "@/lib/site/seo";
import { fetchSiteContent } from "@/lib/site/theme";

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
  "/widerruf",
];

/** The guides' own pages (/ratgeber/<slug>), from the Guides page's content. */
async function guidePaths(): Promise<string[]> {
  try {
    const page = pageCopy(DEFAULT_LOCALE, await fetchSiteContent(DEFAULT_LOCALE), "page-blog");
    const slugs = [...guidesOf(page), ...serviceGuidesOf(page)].map((guide) => guide.slug.trim()).filter((slug) => /^[a-z0-9-]+$/.test(slug));
    return [...new Set(slugs)].map((slug) => `/ratgeber/${slug}`);
  } catch {
    return [];
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  return [...PAGES, ...(await guidePaths())].flatMap((path) =>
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
