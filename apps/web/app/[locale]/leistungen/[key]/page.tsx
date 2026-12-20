import type { Metadata } from "next";
import { notFound } from "next/navigation";

import type { Locale } from "@/lib/i18n/config";
import { alternatesFor } from "@/lib/site/seo";
import { siteService, type SiteService } from "@/lib/site/services";
import { fetchCatalogServices } from "@/lib/site/theme";
import { cardItems } from "@/app/components/mon/blocks/ServicePage";
import { ctaOf, loadPage } from "@/app/components/mon/blocks/content";
import { PageHero } from "@/app/components/mon/blocks/PageHero";
import { Cards, ClosingCta } from "@/app/components/mon/blocks/Sections";
import { siteHref } from "@/app/components/mon/links";

const SECTION = "page-services";

type Params = { params: Promise<{ locale: Locale; key: string }> };

async function findService(key: string, locale: Locale): Promise<SiteService | null> {
  const service = (await fetchCatalogServices()).find((entry) => entry.key === key && !entry.isBuiltin);
  if (!service) return null;
  const shown = siteService(service, locale);
  return shown.name ? shown : null;
}

export async function generateMetadata(props: Params): Promise<Metadata> {
  const params = await props.params;
  const service = await findService(params.key, params.locale);
  if (!service) return {};
  const description = service.tagline || service.description;
  return { title: service.name, ...(description ? { description } : {}), alternates: alternatesFor(params.locale, `/leistungen/${params.key}`) };
}

export default async function CustomServicePage(props: Params) {
  const params = await props.params;
  const [service, page] = await Promise.all([findService(params.key, params.locale), loadPage(params.locale, SECTION)]);
  if (!service) notFound();

  const { c, chrome, locale } = page;
  const book = (type: "private" | "business") => siteHref(locale, `/rechner?type=${type}&services=${encodeURIComponent(service.key)}`);
  const business = c("forwho.2.title");

  return (
    <>
      <PageHero
        crumbs={[
          { label: chrome["nav.home"]?.trim() ?? "", href: siteHref(locale, "/") },
          { label: c("meta.title"), href: siteHref(locale, "/leistungen") },
          { label: service.name, href: siteHref(locale, service.href) },
        ].filter((crumb) => crumb.label)}
        eyebrow={c("hero.eyebrow")}
        title={service.name}
        sub={service.description || service.tagline}
        img={service.img}
        btn={{ label: c("hero.btn") || chrome["nav.book"]?.trim() || service.name, href: book("private") }}
        btn2={business ? { label: business, href: book("business") } : undefined}
      />
      <Cards eyebrow={c("forwho.eyebrow")} title={c("forwho.title")} items={cardItems(page, "forwho")} minW="320px" />
      <ClosingCta cta={ctaOf(page)} question />
    </>
  );
}
