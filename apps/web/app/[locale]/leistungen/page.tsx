import type { Metadata } from "next";

import type { Locale } from "@/lib/i18n/config";
import { ServicePanels } from "@/app/components/mon/blocks/client";
import { ctaOf, loadPage, mythsOf, pageMetadata } from "@/app/components/mon/blocks/content";
import { PageHero } from "@/app/components/mon/blocks/PageHero";
import { Cards, ClosingCta, Myths } from "@/app/components/mon/blocks/Sections";
import { cardItems, heroOf } from "@/app/components/mon/blocks/ServicePage";
import { siteHref } from "@/app/components/mon/links";
import { siteServices } from "@/lib/site/services";
import { fetchCatalogServices } from "@/lib/site/theme";

/**
 * All services (the prototype's `#/services`): the hero, the four services
 * as photo panels that open on hover, private or business, the expectation
 * cards and the closing pair. CMS section `page-services`. (The "Vier Schritte
 * vom Plan bis zum Schlüssel." steps were taken off the page.)
 */

const SECTION = "page-services";

export async function generateMetadata(props: { params: Promise<{ locale: Locale }> }): Promise<Metadata> {
  const params = await props.params;
  return pageMetadata(params.locale, SECTION, "/leistungen");
}

export default async function ServicesPage(props: { params: Promise<{ locale: Locale }> }) {
  const params = await props.params;
  const [page, catalog] = await Promise.all([loadPage(params.locale, SECTION), fetchCatalogServices()]);
  const { c, items, img } = page;
  const panels = items("panels", ["name", "short", "href"]).map((panel, i) => ({
    ...panel,
    href: siteHref(page.locale, panel.href),
    img: img(`panels.${i + 1}.img`) ?? "",
  }));
  const custom = siteServices(catalog, page.locale).map((service) => ({
    name: service.name,
    short: service.tagline,
    href: siteHref(page.locale, service.href),
    img: service.img,
  }));

  return (
    <>
      <PageHero {...heroOf(page)} />
      <section style={{ position: "relative" }}>
        <ServicePanels more={c("panels.more")} items={[...panels, ...custom.filter((service) => !panels.some((panel) => panel.href === service.href))]} />
      </section>
      <Cards eyebrow={c("forwho.eyebrow")} title={c("forwho.title")} items={cardItems(page, "forwho")} minW="320px" />
      <Myths {...mythsOf(page)} />
      <ClosingCta cta={ctaOf(page)} question />
    </>
  );
}
