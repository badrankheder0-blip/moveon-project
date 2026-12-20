"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * A page that does not exist (an old link, a guide taken offline, a typo).
 *
 * Next.js rendered its own bare 404 here, outside the site's layout, and the
 * browser logged DOM errors while swapping documents. This one sits inside
 * the locale layout: the site's header and footer, the page's language, and a
 * way back to the home page or the booking planner.
 */
const TEXT = {
  de: { title: "Seite nicht gefunden", body: "Diese Seite gibt es nicht (mehr). Vielleicht hilft Ihnen einer dieser Wege weiter:", home: "Zur Startseite", book: "Jetzt buchen", contact: "Kontakt" },
  en: { title: "Page not found", body: "This page does not exist (any more). One of these may help:", home: "Go to the home page", book: "Book now", contact: "Contact" },
  ar: { title: "الصفحة غير موجودة", body: "هذه الصفحة غير موجودة أو لم تعد متاحة. قد يساعدك أحد هذه الروابط:", home: "إلى الصفحة الرئيسية", book: "احجز الآن", contact: "تواصل معنا" },
  tr: { title: "Sayfa bulunamadı", body: "Bu sayfa yok (artık). Şunlardan biri işinize yarayabilir:", home: "Ana sayfaya git", book: "Hemen rezervasyon yap", contact: "İletişim" },
} as const;

export default function NotFound() {
  const segment = (usePathname() ?? "/de").split("/")[1] ?? "de";
  const locale = (segment in TEXT ? segment : "de") as keyof typeof TEXT;
  const t = TEXT[locale];

  return (
    <section style={{ minHeight: "60vh", display: "grid", placeItems: "center", padding: "64px 20px" }}>
      <div style={{ maxWidth: 560, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 16 }}>
        <span style={{ font: "700 64px/1 var(--font-display, inherit)", color: "#d71635" }}>404</span>
        <h1 style={{ font: "700 28px/1.2 var(--font-display, inherit)", color: "#1d2220", margin: 0 }}>{t.title}</h1>
        <p style={{ fontSize: 16, lineHeight: 1.6, color: "#4a514d", margin: 0 }}>{t.body}</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "center", marginTop: 8 }}>
          <Link href={`/${locale}`} style={{ padding: "12px 20px", borderRadius: 10, background: "#d71635", color: "#ffffff", fontWeight: 700, textDecoration: "none" }}>
            {t.home}
          </Link>
          <Link href={`/${locale}/rechner`} style={{ padding: "12px 20px", borderRadius: 10, border: "1px solid #d71635", color: "#d71635", fontWeight: 700, textDecoration: "none" }}>
            {t.book}
          </Link>
          <Link href={`/${locale}/kontakt`} style={{ padding: "12px 20px", borderRadius: 10, border: "1px solid #e3e5de", color: "#1d2220", fontWeight: 600, textDecoration: "none" }}>
            {t.contact}
          </Link>
        </div>
      </div>
    </section>
  );
}
