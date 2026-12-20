import type { Metadata } from "next";

import type { Locale } from "@/lib/i18n/config";
import { LegalFrame, legalMetadata } from "@/app/components/mon/blocks/LegalFrame";

/** The terms of service, in the website prototype's legal frame. CMS section `page-terms`. */

const SECTION = "page-terms";

export async function generateMetadata(props: { params: Promise<{ locale: Locale }> }): Promise<Metadata> {
  const params = await props.params;
  return legalMetadata(params.locale, SECTION, "/agb");
}

export default async function Page(props: { params: Promise<{ locale: Locale }> }) {
  const params = await props.params;
  return <LegalFrame locale={params.locale} section={SECTION} />;
}