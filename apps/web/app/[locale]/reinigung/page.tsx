import type { Metadata } from "next";

import type { Locale } from "@/lib/i18n/config";
import { pageMetadata } from "@/app/components/mon/blocks/content";
import { ServicePage } from "@/app/components/mon/blocks/ServicePage";

/**
 * The cleaning service page, as the website prototype draws a service page
 * (`#/services/cleaning`). Every word, photo and link is a row of the CMS
 * section `service-cleaning` (packages/db/src/pages-content.ts).
 */

const SECTION = "service-cleaning";

export async function generateMetadata(props: { params: Promise<{ locale: Locale }> }): Promise<Metadata> {
  const params = await props.params;
  return pageMetadata(params.locale, SECTION, "/reinigung");
}

export default async function Page(props: { params: Promise<{ locale: Locale }> }) {
  const params = await props.params;
  return <ServicePage locale={params.locale} section={SECTION} />;
}