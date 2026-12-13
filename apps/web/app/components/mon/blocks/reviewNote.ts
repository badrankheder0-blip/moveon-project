import type { Locale } from "@/lib/i18n/config";

/**
 * What the site tells visitors about its reviews (§ 5b (3) UWG): whether and
 * how it makes sure they come from customers who used the service.
 *
 * Fixed rather than editable, because it describes what the code does — a
 * review can only be written from the account for a completed booking — and
 * an edited version could promise something the code does not do. A
 * "selection" block (homepage, service pages) shows only four- and five-star
 * reviews and says so.
 */
const NOTE: Record<Locale, { all: string; selection: string }> = {
  de: {
    all: "Bewerten können nur Kundinnen und Kunden mit einem abgeschlossenen Auftrag bei uns: jede Bewertung gehört zu einem echten Auftrag. Wir prüfen Bewertungen vor der Veröffentlichung auf Beleidigungen und persönliche Daten.",
    selection: "Eine Auswahl von Bewertungen mit 4 oder 5 Sternen. Bewerten können nur Kundinnen und Kunden mit einem abgeschlossenen Auftrag bei uns.",
  },
  en: {
    all: "Only customers who completed a job with us can leave a review: every review belongs to a real order. We check reviews for insults and personal data before publishing them.",
    selection: "A selection of four- and five-star reviews. Only customers who completed a job with us can leave a review.",
  },
  ar: {
    all: "لا يمكن التقييم إلا للزبائن الذين أنهوا طلباً معنا، فكل تقييم مرتبط بطلب حقيقي. نراجع التقييمات قبل نشرها بحثاً عن الإساءات والبيانات الشخصية.",
    selection: "مختارات من تقييمات بأربع أو خمس نجوم. لا يمكن التقييم إلا للزبائن الذين أنهوا طلباً معنا.",
  },
  tr: {
    all: "Yalnızca bizimle bir işi tamamlamış müşteriler yorum yazabilir: her yorum gerçek bir siparişe aittir. Yorumları yayınlamadan önce hakaret ve kişisel veriler açısından kontrol ederiz.",
    selection: "4 veya 5 yıldızlı yorumlardan bir seçki. Yalnızca bizimle bir işi tamamlamış müşteriler yorum yazabilir.",
  },
};

export function reviewNote(locale: Locale, selection: boolean): string {
  return NOTE[locale][selection ? "selection" : "all"];
}
