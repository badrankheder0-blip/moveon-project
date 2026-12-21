import type { Metadata } from "next";
import type { ReactNode } from "react";

import { isLocale, type Locale } from "@/lib/i18n/config";
import { alternatesFor } from "@/lib/site/seo";

/** A sign-in page: its own title, and kept out of search results. */
const TITLE: Record<Locale, string> = { de: "Passwort vergessen", en: "Forgot password", ar: "نسيت كلمة المرور", tr: "Şifremi unuttum" };

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale: Locale = isLocale(raw) ? raw : "de";
  return { title: TITLE[locale], robots: { index: false, follow: true }, alternates: alternatesFor(locale, "/passwort-vergessen") };
}

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
