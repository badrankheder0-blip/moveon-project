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

/**
 * Search-result descriptions for pages whose content has no
 * `meta.description` row: they used to inherit the site's default one,
 * so search results showed the same text for the imprint and the planner.
 */
const DESCRIPTIONS: Record<string, Record<Locale, string>> = {
  "/rechner": {
    de: "Planen und buchen Sie Umzug, Reinigung, Renovierung oder Entrümpelung in NRW online, mit sofortigem Festpreis.",
    en: "Plan and book a move, cleaning, renovation or clearance in NRW online, with an instant fixed price.",
    ar: "خطّط واحجز النقل أو التنظيف أو الترميم أو إزالة الأغراض في NRW عبر الإنترنت، مع سعر ثابت فوري.",
    tr: "NRW'de taşınma, temizlik, tadilat veya boşaltma hizmetini çevrimiçi planlayın ve anında sabit fiyatla rezervasyon yapın.",
  },
  "/preise": {
    de: "Die Preise von m.on im Überblick: Kilometer, Etagen, Volumen, Umzugshelfer und Zusatzleistungen, wie der Rechner sie berechnet.",
    en: "m.on's prices at a glance: distance, floors, volume, movers and extras, exactly as the calculator charges them.",
    ar: "أسعار m.on بنظرة واحدة: المسافة والطوابق والحجم والعمّال والإضافات، كما تحسبها الحاسبة تماماً.",
    tr: "m.on fiyatlarına genel bakış: mesafe, katlar, hacim, taşıyıcılar ve ek hizmetler, tam hesaplayıcının hesapladığı gibi.",
  },
  "/impressum": {
    de: "Impressum von m.on: Anbieter, Anschrift, Kontakt, Register- und Steuerangaben.",
    en: "m.on's imprint: provider, address, contact, register and tax details.",
    ar: "بيانات الناشر لـ m.on: الجهة المقدّمة والعنوان والتواصل وبيانات السجل والضرائب.",
    tr: "m.on künyesi: sağlayıcı, adres, iletişim, sicil ve vergi bilgileri.",
  },
  "/datenschutz": {
    de: "Wie m.on Ihre personenbezogenen Daten verarbeitet und welche Rechte Sie nach der DSGVO haben.",
    en: "How m.on processes your personal data and the rights you have under the GDPR.",
    ar: "كيف تعالج m.on بياناتك الشخصية وما حقوقك وفق اللائحة العامة لحماية البيانات.",
    tr: "m.on'un kişisel verilerinizi nasıl işlediği ve GDPR kapsamındaki haklarınız.",
  },
  "/agb": {
    de: "Die Allgemeinen Geschäftsbedingungen von m.on für Umzug, Reinigung, Renovierung und Entrümpelung.",
    en: "m.on's terms and conditions for moving, cleaning, renovation and clearance.",
    ar: "الشروط والأحكام العامة لدى m.on للنقل والتنظيف والترميم وإزالة الأغراض.",
    tr: "m.on'un taşınma, temizlik, tadilat ve boşaltma için genel şartları.",
  },
  "/cookies": {
    de: "Welche Cookies m.on verwendet und wo Sie Ihre Einwilligung jederzeit ändern.",
    en: "Which cookies m.on uses and where to change your consent at any time.",
    ar: "ملفات تعريف الارتباط التي تستخدمها m.on وأين تغيّر موافقتك في أي وقت.",
    tr: "m.on'un hangi çerezleri kullandığı ve onayınızı her zaman nerede değiştirebileceğiniz.",
  },
};

export function descriptionFor(locale: Locale, path: string, fromContent?: string): string | undefined {
  return fromContent?.trim() || DESCRIPTIONS[path]?.[locale] || undefined;
}
