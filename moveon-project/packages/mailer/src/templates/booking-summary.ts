import { formatArrivalWindow, formatCalendarDate, formatCurrency, type Locale, SERVICE_LABELS } from "@mon/core";

import type { RenderedTemplate } from "../types.js";
import { renderHtml, renderText, type LayoutBlock, type LayoutInput, afterGreeting } from "./layout.js";

/**
 * One email for a booking of several services.
 *
 * Each service keeps its own confirmation and PDF; this one gathers them: what
 * was booked, the total, and a single deposit for all of them under one
 * reference, so the customer transfers once instead of once per service.
 */
export type SummaryService = "moving" | "cleaning" | "disposal" | "renovation";

export interface BookingSummaryPayload {
  /** The combined booking's reference, also the transfer reference. */
  reference: string;
  name?: string | undefined;
  services: {
    service: SummaryService;
    reference: string;
    /** "YYYY-MM-DD". */
    date?: string | undefined;
    /** "HH:MM:SS". */
    time?: string | undefined;
    totalGross: string;
    /** Still being checked by the office: listed, not yet in the deposit. */
    pending?: boolean | undefined;
  }[];
  totalGross: string;
  /** The one deposit for every confirmed service. */
  depositAmount: string;
  /** Already paid towards the deposit (e.g. online). */
  paidAmount?: string | undefined;
  bank?: { intro: string; lines: string[] } | undefined;
  /** How the customer chose to pay, when not by transfer. */
  payment?: "online" | "cash" | undefined;
  url?: string | undefined;
}

interface Copy {
  subject: (reference: string) => string;
  heading: string;
  intro: (count: number) => string;
  services: Record<SummaryService, string>;
  labels: { reference: string; total: string; deposit: string; paid: string; pending: string };
  oneDeposit: string;
  online: string;
  cash: string;
  paidAll: string;
  pendingNote: string;
  button: string;
}


/** The services' names in one language: the shared words every page uses. */
const servicesIn = (locale: Locale): Record<SummaryService, string> => ({
  moving: SERVICE_LABELS.moving[locale],
  cleaning: SERVICE_LABELS.cleaning[locale],
  disposal: SERVICE_LABELS.disposal[locale],
  renovation: SERVICE_LABELS.renovation[locale],
});
const COPY: Record<Locale, Copy> = {
  de: {
    subject: (r) => `Ihre Buchung ${r} – Gesamtübersicht`,
    heading: "Ihre Buchung auf einen Blick",
    intro: (n) => `vielen Dank für Ihre Buchung. Sie haben ${n} Leistungen bei uns gebucht. Jede Leistung hat ihre eigene Bestätigung erhalten. Hier finden Sie alles zusammen, mit einer einzigen Anzahlung für alle Leistungen. Die Gesamtübersicht liegt als PDF bei.`,
    services: servicesIn("de"),
    labels: { reference: "Buchungsnummer", total: "Gesamtpreis aller Leistungen", deposit: "Anzahlung (einmalig für alle Leistungen)", paid: "Bereits bezahlt", pending: "wird noch geprüft" },
    oneDeposit: "Die Anzahlung für alle Leistungen begleichen Sie mit einer einzigen Zahlung. Die Restbeträge rechnen wir je Leistung nach dem Termin ab.",
    online: "Sie haben die Online-Zahlung gewählt: Die Anzahlung für alle Leistungen bezahlen Sie in einem Schritt in Ihrem Kundenkonto.",
    cash: "Sie haben Barzahlung gewählt: Die Anzahlung für alle Leistungen begleichen Sie einmal am ersten Termin.",
    paidAll: "Die Anzahlung ist bereits vollständig bezahlt. Vielen Dank!",
    pendingNote: "Leistungen, die wir noch prüfen, sind in der Anzahlung noch nicht enthalten. Sie erhalten dazu eine eigene Bestätigung.",
    button: "Buchungen ansehen",
  },
  en: {
    subject: (r) => `Your booking ${r} – overview`,
    heading: "Your booking at a glance",
    intro: (n) => `thank you for your booking. You booked ${n} services with us. Each service has received its own confirmation. Here is everything together, with a single deposit for all of them. The overview is attached as a PDF.`,
    services: servicesIn("en"),
    labels: { reference: "Booking number", total: "Total for all services", deposit: "Deposit (once for all services)", paid: "Already paid", pending: "being checked" },
    oneDeposit: "Please transfer the deposit in one single payment. The remaining amounts are invoiced per service after the date.",
    online: "You chose to pay online: pay the deposit for all services in one step in your account.",
    cash: "You chose to pay cash: settle the deposit for all services once, on the first date.",
    paidAll: "The deposit has already been paid in full. Thank you!",
    pendingNote: "Services we are still checking are not yet part of the deposit. You will receive a separate confirmation for them.",
    button: "View bookings",
  },
  ar: {
    subject: (r) => `حجزك ${r} – ملخص شامل`,
    heading: "حجزك في لمحة واحدة",
    intro: (n) => `شكراً لحجزك. لقد حجزت ${n} خدمات لدينا. وصلك تأكيد منفصل لكل خدمة، وهنا تجد كل شيء معاً مع دفعة أولى واحدة لجميع الخدمات. الملخص مرفق كملف PDF.`,
    services: servicesIn("ar"),
    labels: { reference: "رقم الحجز", total: "السعر الإجمالي لكل الخدمات", deposit: "الدفعة الأولى (مرة واحدة لكل الخدمات)", paid: "المدفوع حتى الآن", pending: "قيد المراجعة" },
    oneDeposit: "يُرجى تحويل الدفعة الأولى في دفعة واحدة فقط. أما المبالغ المتبقية فنصدر فاتورتها لكل خدمة بعد الموعد.",
    online: "اخترت الدفع عبر الإنترنت: ادفع الدفعة الأولى لكل الخدمات بخطوة واحدة من حسابك.",
    cash: "اخترت الدفع نقداً: تُدفع الدفعة الأولى لكل الخدمات مرة واحدة في الموعد الأول.",
    paidAll: "تم دفع الدفعة الأولى بالكامل. شكراً لك!",
    pendingNote: "الخدمات التي ما زلنا نراجعها غير مشمولة بالدفعة الأولى بعد، وسيصلك تأكيد منفصل بخصوصها.",
    button: "عرض الحجوزات",
  },
  tr: {
    subject: (r) => `Rezervasyonunuz ${r} – genel bakış`,
    heading: "Rezervasyonunuz tek bakışta",
    intro: (n) => `rezervasyonunuz için teşekkür ederiz. Bizden ${n} hizmet aldınız. Her hizmet için ayrı bir onay gönderildi. Burada hepsini, tüm hizmetler için tek bir ön ödemeyle birlikte bulabilirsiniz. Genel bakış PDF olarak ektedir.`,
    services: servicesIn("tr"),
    labels: { reference: "Rezervasyon numarası", total: "Tüm hizmetlerin toplamı", deposit: "Ön ödeme (tüm hizmetler için tek sefer)", paid: "Ödenen", pending: "inceleniyor" },
    oneDeposit: "Lütfen ön ödemeyi tek bir havale ile gönderin. Kalan tutarlar randevudan sonra her hizmet için ayrı faturalandırılır.",
    online: "Çevrimiçi ödemeyi seçtiniz: tüm hizmetlerin ön ödemesini hesabınızdan tek adımda yapın.",
    cash: "Nakit ödemeyi seçtiniz: tüm hizmetlerin ön ödemesini ilk randevuda bir kez ödersiniz.",
    paidAll: "Ön ödeme tamamen ödendi. Teşekkür ederiz!",
    pendingNote: "Henüz incelediğimiz hizmetler ön ödemeye dahil değildir. Bunlar için ayrı bir onay alacaksınız.",
    button: "Rezervasyonları görüntüle",
  },
};

const GREETINGS: Record<Locale, (name: string) => string> = {
  de: (n) => `Hallo ${n},`,
  en: (n) => `Hello ${n},`,
  ar: (n) => `مرحباً ${n}،`,
  tr: (n) => `Merhaba ${n},`,
};

export function bookingSummaryTemplate(payload: BookingSummaryPayload, locale: Locale): RenderedTemplate {
  const copy = COPY[locale];
  const blocks: LayoutBlock[] = [];
  const intro = copy.intro(payload.services.length);
  if (payload.name) blocks.push({ paragraph: GREETINGS[locale](payload.name) });
  blocks.push({ paragraph: afterGreeting(intro.charAt(0).toUpperCase() + intro.slice(1), locale, !!payload.name) });

  blocks.push({
    lines: payload.services.map((entry) => {
      const when = entry.date ? `${formatCalendarDate(entry.date, locale)}${entry.time ? ` · ${formatArrivalWindow(entry.time)}` : ""}` : "";
      const state = entry.pending ? ` (${copy.labels.pending})` : "";
      return [`${copy.services[entry.service]} (${entry.reference})`, when, `${formatCurrency(entry.totalGross, locale)}${state}`].filter(Boolean).join(" · ");
    }),
  });

  const deposit = Number.parseFloat(payload.depositAmount) || 0;
  const paid = Number.parseFloat(payload.paidAmount ?? "0") || 0;
  const facts = [
    `${copy.labels.reference}: ${payload.reference}`,
    `${copy.labels.total}: ${formatCurrency(payload.totalGross, locale)}`,
  ];
  if (deposit > 0) facts.push(`${copy.labels.deposit}: ${formatCurrency(payload.depositAmount, locale)}`);
  if (paid > 0) facts.push(`${copy.labels.paid}: ${formatCurrency(payload.paidAmount ?? "0", locale)}`);
  blocks.push({ lines: facts });

  if (deposit > 0 && paid + 0.005 >= deposit) {
    blocks.push({ paragraph: copy.paidAll });
  } else if (deposit > 0 && payload.payment) {
    blocks.push({ paragraph: copy[payload.payment] });
  } else if (deposit > 0) {
    blocks.push({ paragraph: copy.oneDeposit });
    if (payload.bank && payload.bank.lines.length > 0) {
      blocks.push({ paragraph: payload.bank.intro });
      blocks.push({ lines: payload.bank.lines });
    }
  }
  if (payload.services.some((entry) => entry.pending)) blocks.push({ paragraph: copy.pendingNote });
  if (payload.url) blocks.push({ button: { label: copy.button, url: payload.url } });

  const layout: LayoutInput = { locale, heading: copy.heading, blocks, reason: "transaction" };
  return { subject: copy.subject(payload.reference), html: renderHtml(layout), text: renderText(layout) };
}
