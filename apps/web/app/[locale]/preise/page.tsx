import type { Metadata } from "next";

import { lineParams } from "@/lib/booking/line-params";
import type { Locale } from "@/lib/i18n/config";
import ar from "@/lib/i18n/messages/ar.json";
import de from "@/lib/i18n/messages/de.json";
import en from "@/lib/i18n/messages/en.json";
import tr from "@/lib/i18n/messages/tr.json";
import { createTranslator, formatCurrency, type Messages } from "@/lib/i18n/translate";
import { alternatesFor, descriptionFor } from "@/lib/site/seo";
import { fetchPriceExample, fetchSiteContent } from "@/lib/site/theme";
import { PageHero, path, readList, type Copy } from "@/app/components/site/Blocks";
import { EstimatePreview, NoticePill, RateTable } from "@/app/components/site/Blocks2";

/**
 * The pricing page.
 *
 * Built from the M.io "page-pricing" frame: a white centred hero closed by the
 * fixed-price chip, the live moving rates as a table, and a worked
 * estimate that hands off to the live calculator. The frame carries no closing
 * CTA band — the estimate's button is the page's call to action — and no
 * imagery, so none is invented here.
 *
 * Every string is a `content_blocks` row under the `page-pricing` section.
 */

const SECTION = "page-pricing";

const MESSAGES: Record<Locale, Messages> = { de, en, ar, tr };

const RATE_ORDER = ["perKm", "perFloor", "perM3", "perHour", "movingMinimum", "saturdayMoving", "holiday", "packingPerM3", "parkingZone", "transportInsurance"] as const;

export async function generateMetadata(
  props: {
    params: Promise<{ locale: Locale }>;
  }
): Promise<Metadata> {
  const params = await props.params;
  const sections = await fetchSiteContent(params.locale, SECTION);
  const copy: Copy = sections[SECTION] ?? {};

  // This was a hardcoded German string served to all four locales. The
  // `meta.title` row that page-about and page-faq read does not exist under
  // `page-pricing` yet, so the hero headline stands in until an editor adds
  // one — it is at least the page's own name in the reader's language.
  const name = copy["meta.title"] ?? copy["hero.headline"];

  // The layout's template appends the brand; without a name the page
  // inherits the default title rather than a bare brand.
  const description = descriptionFor(params.locale, "/preise", copy["meta.description"]);
  return { ...(name ? { title: name } : {}), ...(description ? { description } : {}), alternates: alternatesFor(params.locale, "/preise") };
}

export default async function PricingPage(props: { params: Promise<{ locale: Locale }> }) {
  const params = await props.params;
  const locale = params.locale;
  const [sections, example] = await Promise.all([fetchSiteContent(locale, SECTION), fetchPriceExample()]);
  const copy: Copy = sections[SECTION] ?? {};


  // The frame marks the third plate — "Elevator Accessibility" answered
  // "Elevator on both sides" — with a green check, the only green anywhere in
  // it. It is an affirmative state marker rather than copy, so it is set here
  // from the frame rather than carried as a `content_blocks` row an editor
  // would have to translate.
  // The area and distance shown are the ones the example is priced with
  // (PRICE_EXAMPLE on the server), and no note: "within the base zone"
  // suggested free kilometres, which the rate card has never had.
  const number = (value: number) => new Intl.NumberFormat(locale).format(value);
  const fields = readList(copy, "estimate.fields", ["label", "value", "hint"]).map(
    (entry, index) => ({
      label: entry.label ?? "",
      value:
        index === 0 && example
          ? `${number(example.areaSqm)} m²`
          : index === 1 && example
            ? `${number(example.distanceKm)} km`
            : (entry.value ?? ""),
      hint: undefined,
      confirmed: index === 2,
    }),
  );

  // The example's price lines and total come from the live pricing engine
  // (GET /api/pricing/example), labelled as on a real quote. They used to be
  // fixed texts that drifted from the rate card (274 € shown, 732,86 € charged).
  // When the API cannot be reached no figures are shown, never stale ones.
  const t = createTranslator(locale, MESSAGES[locale] ?? MESSAGES.de, MESSAGES.de);
  const lines = (example?.lines ?? []).map((line) => ({
    label: t(`line.${line.key.replace(/^line\./, "")}`, { values: lineParams(line.params, locale) }),
    value: formatCurrency(line.amount, locale),
  }));
  const totalValue = example ? formatCurrency(example.totalGross, locale) : undefined;

  // The rate table is the live rate card (Dashboard → Prices), the same
  // figures the calculator charges. It was CMS text ("from €129", "€1.80/km
  // above 20 km", "−€25 with a lift") that matched none of them. Without the
  // API there is no table, never stale figures.
  const factors = RATE_ORDER.flatMap((key) => {
    const amount = example?.rates?.[key];
    if (!amount) return [];
    return [
      {
        factor: t(`pricing.rate.${key}.factor`),
        rate: t(`pricing.rate.${key}.rate`, { values: { amount: formatCurrency(amount, locale) } }),
        scope: t(`pricing.rate.${key}.scope`),
      },
    ];
  });

  return (
    <>
      <PageHero
        eyebrow={copy["hero.eyebrow"]}
        headline={copy["hero.headline"]}
        subline={copy["hero.subline"]}
      />

      <NoticePill text={copy["hero.badge"]} attached />

      <RateTable
        headline={copy["factors.headline"]}
        columns={{
          factor: copy["factors.col.factor"] ?? "",
          rate: copy["factors.col.rate"] ?? "",
          scope: copy["factors.col.scope"] ?? "",
        }}
        rows={factors}
      />

      <EstimatePreview
        eyebrow={copy["estimate.eyebrow"]}
        headline={copy["estimate.headline"]}
        subline={copy["estimate.subline"]}
        fields={fields}
        panelTitle={copy["estimate.panel.title"]}
        lines={lines}
        totalLabel={copy["estimate.total.label"]}
        totalValue={totalValue}
        cta={
          copy["estimate.cta"]
            ? { label: copy["estimate.cta"], href: path(locale, "/rechner") }
            : undefined
        }
      />
    </>
  );
}
