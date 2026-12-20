import type { Locale } from "./locale.js";

/**
 * The words for the system's codes — statuses and built-in services — in one
 * place, so the customer's account, the dashboard, its exports (Excel/PDF),
 * the emails and the reports all call the same thing by the same name.
 *
 * Before, each surface kept its own copy and they drifted: an order was "Neu"
 * in the export and "In Prüfung" on the page, "Erledigt" in the reports and
 * "Abgeschlossen" for the customer. Change a word here and it changes
 * everywhere.
 */
export type Words = Record<Locale, string>;

const w = (de: string, en: string, ar: string, tr: string): Words => ({ de, en, ar, tr });

export const ORDER_STATUS_LABELS = {
  quoted: w("In Prüfung", "Under review", "قيد المراجعة", "İnceleniyor"),
  confirmed: w("Bestätigt", "Confirmed", "مؤكد", "Onaylandı"),
  completed: w("Abgeschlossen", "Completed", "مكتمل", "Tamamlandı"),
  cancelled: w("Storniert", "Cancelled", "ملغى", "İptal edildi"),
} as const satisfies Record<string, Words>;

/** Where an order's money stands, as both sides show it. */
export const PAYMENT_STAGE_LABELS = {
  open: w("Offen", "Open", "غير مدفوع", "Açık"),
  deposit: w("Anzahlung erhalten", "Deposit received", "وصلت الدفعة الأولى", "Ön ödeme alındı"),
  paid: w("Vollständig bezahlt", "Paid in full", "مدفوع بالكامل", "Tamamı ödendi"),
} as const satisfies Record<string, Words>;

type Money = string | number | null | undefined;

/**
 * How far a confirmed order's payment has come: paid in full, its deposit in,
 * or neither (null). Other statuses show the status itself. The account, the
 * dashboard and the export all decide with this one rule, in whole cents.
 */
export function paymentStageOf(order: { status: string; totalGross: Money; paidAmount: Money; depositAmount?: Money }): "paid" | "deposit" | null {
  if (order.status !== "confirmed") return null;
  const cents = (value: Money) => Math.round((Number(value) || 0) * 100);
  const paid = cents(order.paidAmount);
  const deposit = cents(order.depositAmount);
  if (paid > 0 && paid >= cents(order.totalGross)) return "paid";
  if (deposit > 0 && paid >= deposit) return "deposit";
  return null;
}

/**
 * The four built-in services. The office can rename a service in the
 * dashboard (the services table), and a surface that has that name uses it;
 * these are the names it is seeded with, for everything that has only the key.
 */
export const SERVICE_LABELS = {
  moving: w("Umzug", "Moving", "نقل الأثاث", "Taşınma"),
  cleaning: w("Reinigung", "Cleaning", "التنظيف", "Temizlik"),
  renovation: w("Renovierung", "Renovation", "الترميم", "Tadilat"),
  disposal: w("Entrümpelung", "Junk Removal", "إزالة الأغراض القديمة", "Eşya tasfiyesi"),
} as const satisfies Record<string, Words>;

export const INVOICE_STATUS_LABELS = {
  draft: w("Entwurf", "Draft", "مسودة", "Taslak"),
  sent: w("Versendet", "Sent", "مرسلة", "Gönderildi"),
  overdue: w("Überfällig", "Overdue", "متأخرة", "Gecikmiş"),
  paid: w("Bezahlt", "Paid", "مدفوعة", "Ödendi"),
  cancelled: w("Storniert", "Cancelled", "ملغاة", "İptal edildi"),
} as const satisfies Record<string, Words>;

/** Office quotes and site visits (Angebote). */
export const QUOTE_STATUS_LABELS = {
  request: w("Anfrage", "Request", "استفسار", "Talep"),
  visit: w("Besichtigung", "Site visit", "معاينة", "Keşif"),
  sent: w("Angebot gesendet", "Quote sent", "أُرسل العرض", "Teklif gönderildi"),
  accepted: w("Angenommen", "Accepted", "مقبول", "Kabul edildi"),
  declined: w("Abgelehnt", "Declined", "مرفوض", "Reddedildi"),
  withdrawn: w("Vom Kunden storniert", "Cancelled by customer", "ألغاه الزبون", "Müşteri iptal etti"),
} as const satisfies Record<string, Words>;

export const CLAIM_STATUS_LABELS = {
  reported: w("Gemeldet", "Reported", "تم الإبلاغ", "Bildirildi"),
  checking: w("In Prüfung", "Checking", "قيد المراجعة", "İnceleniyor"),
  insurer: w("Bei der Versicherung", "With the insurer", "لدى شركة التأمين", "Sigortada"),
  resolved: w("Erledigt", "Resolved", "تم الحل", "Çözüldü"),
  rejected: w("Abgelehnt", "Rejected", "مرفوض", "Reddedildi"),
} as const satisfies Record<string, Words>;

/** Website inbox messages (contact, business, partner, job). */
export const LEAD_STATUS_LABELS = {
  new: w("Neu", "New", "جديدة", "Yeni"),
  read: w("Gelesen", "Read", "مقروءة", "Okundu"),
  replied: w("Beantwortet", "Replied", "تم الرد", "Yanıtlandı"),
  closed: w("Geschlossen", "Closed", "مغلقة", "Kapalı"),
} as const satisfies Record<string, Words>;

/** A code's word in a language; the code itself when the map has none. */
export function labelOf(map: Record<string, Words>, code: string | null | undefined, locale: Locale): string {
  if (!code) return "";
  return map[code]?.[locale] ?? map[code]?.de ?? code;
}

/** The same map with each key prefixed, for text tables keyed like `st_paid`. */
export function prefixed<P extends string, M extends Record<string, Words>>(prefix: P, map: M): { [K in keyof M & string as `${P}${K}`]: Words } {
  return Object.fromEntries(Object.entries(map).map(([key, words]) => [`${prefix}${key}`, words])) as { [K in keyof M & string as `${P}${K}`]: Words };
}
