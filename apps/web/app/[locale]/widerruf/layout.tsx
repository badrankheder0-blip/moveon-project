import type { Metadata } from "next";
import type { ReactNode } from "react";

import { isLocale, type Locale } from "@/lib/i18n/config";
import { alternatesFor } from "@/lib/site/seo";

/**
 * The withdrawal page is a client component, so its title, description and
 * canonical come from here. Without them it showed the site's default
 * title and description and had no canonical.
 */
const TITLE: Record<Locale, string> = {
  de: "Vertrag widerrufen",
  en: "Withdraw from a contract",
  ar: "إلغاء العقد",
  tr: "Sözleşmeden cayma",
};

const DESCRIPTION: Record<Locale, string> = {
  de: "Widerrufen Sie online einen Vertrag mit m.on, mit sofortiger Eingangsbestätigung per E-Mail, und lesen Sie die Widerrufsbelehrung.",
  en: "Withdraw online from a contract with m.on, with an immediate confirmation of receipt by email, and read the cancellation policy.",
  ar: "ألغِ عقدك مع m.on عبر الإنترنت مع تأكيد فوري بالبريد الإلكتروني، واطّلع على سياسة الإلغاء.",
  tr: "m.on ile yaptığınız sözleşmeden çevrimiçi cayın, alındı onayı hemen e-postayla gelsin; cayma bildirimini okuyun.",
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : "de";
  return { title: TITLE[locale], description: DESCRIPTION[locale], alternates: alternatesFor(locale, "/widerruf") };
}

export default function WithdrawalLayout({ children }: { children: ReactNode }) {
  return children;
}
