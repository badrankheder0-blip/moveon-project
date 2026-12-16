import { formatCalendarDate, formatClockTime, formatCurrency, type Locale } from "@mon/core";

import type { RenderedTemplate } from "../types.js";
import { renderHtml, renderText, type LayoutBlock, type LayoutInput } from "./layout.js";

/**
 * The stage an order has reached, from the customer's side.
 *
 * `submitted` is not an order status — it is the email for a freshly created
 * order, which the database records as `quoted`. The distinction matters in the
 * copy: to the customer they have just *submitted a request* and are waiting on
 * us, and telling them their order is "quoted" describes our bookkeeping rather
 * than their situation.
 *
 * `rescheduled` and `date_declined` answer the customer's own request to move
 * the date: the office approved it (the date shown is the new one) or could
 * not (the booking stays on its date).
 */
export type OrderStage = "submitted" | "offer" | "booked" | "confirmed" | "completed" | "cancelled" | "rescheduled" | "date_declined";

export interface OrderStatusPayload {
  stage: OrderStage;
  /** The human-facing reference, e.g. "UP-2026-000142". */
  reference: string;
  name?: string | undefined;
  /** "YYYY-MM-DD". Absent on an order with no date agreed yet. */
  scheduledDate?: string | undefined;
  /** "HH:MM:SS" as Postgres returns it. */
  scheduledTime?: string | undefined;
  /** Decimal string, as the money column stores it. */
  totalGross: string;
  depositAmount?: string | undefined;
  /** Only on a cancellation, and only when one was actually charged. */
  cancellationFee?: string | undefined;
  /** A link to the order in the customer's account. */
  url?: string | undefined;
  /** Where to transfer the money, already in the customer's language; on a confirmation. */
  bank?: { intro: string; lines: string[] } | undefined;
  /**
   * Set when this service was booked together with others: the deposit is
   * paid once for all of them, so this email points to the combined overview
   * instead of asking for its own transfer.
   */
  bundle?: { reference: string } | undefined;
  /** The customer pays online (Stripe): the confirmation points to paying in their account. */
  payment?: "online" | undefined;
}

const PAY_ONLINE: Record<Locale, { text: string; button: string }> = {
  de: { text: "Bezahlen Sie die Anzahlung jetzt sicher online in Ihrem Kundenkonto – per Karte, PayPal, Apple Pay, Google Pay, Lastschrift oder Klarna.", button: "Jetzt online bezahlen" },
  en: { text: "Pay the deposit securely online in your account now – by card, PayPal, Apple Pay, Google Pay, direct debit or Klarna.", button: "Pay online now" },
  ar: { text: "ادفع العربون الآن بأمان أونلاين من حسابك: بالبطاقة أو PayPal أو Apple Pay أو Google Pay أو الخصم المباشر أو Klarna.", button: "ادفع أونلاين الآن" },
  tr: { text: "Kaporayı şimdi hesabınızdan güvenle çevrimiçi ödeyin – kart, PayPal, Apple Pay, Google Pay, otomatik ödeme veya Klarna ile.", button: "Şimdi çevrimiçi öde" },
};

const BUNDLE_NOTE: Record<Locale, (reference: string) => string> = {
  de: (r) => `Diese Leistung ist Teil Ihrer Buchung ${r}. Die Anzahlung zahlen Sie nur einmal für alle Leistungen zusammen. Die Gesamtübersicht mit den Zahlungsdaten erhalten Sie in einer separaten E-Mail.`,
  en: (r) => `This service is part of your booking ${r}. You pay the deposit only once for all services together. The overview with the payment details comes in a separate email.`,
  ar: (r) => `هذه الخدمة جزء من حجزك ${r}. تُدفع الدفعة الأولى مرة واحدة فقط لجميع الخدمات معاً، وستصلك الخلاصة الشاملة مع بيانات الدفع في رسالة منفصلة.`,
  tr: (r) => `Bu hizmet ${r} numaralı rezervasyonunuzun bir parçasıdır. Ön ödemeyi tüm hizmetler için yalnızca bir kez yaparsınız. Ödeme bilgilerini içeren genel bakış ayrı bir e-postayla gelir.`,
};

interface Copy {
  subject: (reference: string) => string;
  heading: string;
  intro: string;
  /** What happens next, or nothing when the stage is terminal. */
  next?: string;
  button?: string;
  notice?: string;
  labels: {
    reference: string;
    date: string;
    total: string;
    deposit: string;
    fee: string;
  };
}

const COPY: Record<Locale, Record<OrderStage, Copy>> = {
  de: {
    offer: {
      subject: (r) => `Ihr Angebot ${r}`,
      heading: "Ihr Angebot ist da",
      intro: "Das Angebot finden Sie als PDF im Anhang und in Ihrem Kundenkonto.",
      button: "Auftrag ansehen",
      labels: { reference: "Referenz", date: "Termin", total: "Gesamtpreis", deposit: "Anzahlung", fee: "Stornogebühr" },
    },
    // A booking confirmed as it was made, its overview attached as a PDF.
    booked: {
      subject: (r) => `Buchung ${r} bestätigt`,
      heading: "Ihre Buchung ist bestätigt",
      intro: "Vielen Dank für Ihre Buchung. Der Termin ist fest eingeplant. Die Übersicht mit allen Leistungen und Preisen finden Sie als PDF im Anhang und in Ihrem Kundenkonto.",
      next: "Unser Team meldet sich vor dem Termin, um die letzten Details abzustimmen.",
      button: "Buchung ansehen",
      labels: { reference: "Referenz", date: "Termin", total: "Gesamtpreis", deposit: "Anzahlung", fee: "Gebühr" },
    },
    submitted: {
      subject: (r) => `Anfrage ${r} erhalten`,
      heading: "Wir haben Ihre Anfrage erhalten",
      intro: "Vielen Dank. Ihre Anfrage liegt uns vor und wird jetzt geprüft.",
      next: "Wir melden uns innerhalb eines Werktags mit der Bestätigung. Sie müssen nichts weiter tun.",
      button: "Anfrage ansehen",
      notice: "Der Termin ist erst nach unserer Bestätigung verbindlich.",
      labels: { reference: "Referenz", date: "Wunschtermin", total: "Gesamtpreis", deposit: "Anzahlung", fee: "Gebühr" },
    },
    confirmed: {
      subject: (r) => `Auftrag ${r} bestätigt`,
      heading: "Ihr Auftrag ist bestätigt",
      intro: "Wir haben Ihre Anfrage geprüft und den Termin fest eingeplant.",
      next: "Unser Team meldet sich vor dem Termin, um die letzten Details abzustimmen.",
      button: "Auftrag ansehen",
      labels: { reference: "Referenz", date: "Termin", total: "Gesamtpreis", deposit: "Anzahlung", fee: "Gebühr" },
    },
    completed: {
      subject: (r) => `Auftrag ${r} abgeschlossen`,
      heading: "Ihr Auftrag ist abgeschlossen",
      intro: "Der Auftrag ist erledigt. Vielen Dank, dass Sie sich für uns entschieden haben.",
      next: "Eine Zusammenfassung finden Sie jederzeit in Ihrem Konto. Über eine Bewertung freuen wir uns.",
      button: "Auftrag ansehen",
      labels: { reference: "Referenz", date: "Termin", total: "Gesamtpreis", deposit: "Anzahlung", fee: "Gebühr" },
    },
    rescheduled: {
      subject: (r) => `Neuer Termin für ${r}`,
      heading: "Ihr Termin wurde verschoben",
      intro: "Wir haben Ihre Terminänderung bestätigt. Der Auftrag findet zum neuen Termin statt.",
      button: "Auftrag ansehen",
      labels: { reference: "Referenz", date: "Neuer Termin", total: "Gesamtpreis", deposit: "Anzahlung", fee: "Gebühr" },
    },
    date_declined: {
      subject: (r) => `Terminänderung für ${r}`,
      heading: "Ihr Termin bleibt bestehen",
      intro: "Die gewünschte Terminänderung können wir leider nicht einrichten. Der Auftrag bleibt beim bisherigen Termin.",
      next: "Wenn Ihnen ein anderer Termin passt, antworten Sie einfach auf diese E-Mail oder stellen Sie in Ihrem Konto eine neue Anfrage.",
      button: "Auftrag ansehen",
      labels: { reference: "Referenz", date: "Termin", total: "Gesamtpreis", deposit: "Anzahlung", fee: "Gebühr" },
    },
    cancelled: {
      subject: (r) => `Auftrag ${r} storniert`,
      heading: "Ihr Auftrag wurde storniert",
      intro: "Der Auftrag wurde storniert und der Termin ist wieder freigegeben.",
      button: "Auftrag ansehen",
      labels: { reference: "Referenz", date: "Termin", total: "Gesamtpreis", deposit: "Anzahlung", fee: "Stornogebühr" },
    },
  },
  en: {
    offer: {
      subject: (r) => `Your quote ${r}`,
      heading: "Your quote is ready",
      intro: "Download your quote from the PDF attachment or from your account.",
      button: "View order",
      labels: { reference: "Reference", date: "Date", total: "Total", deposit: "Deposit", fee: "Fee" },
    },
    booked: {
      subject: (r) => `Booking ${r} confirmed`,
      heading: "Your booking is confirmed",
      intro: "Thank you for your booking. The date is firmly planned. The overview with every service and price is attached as a PDF and in your account.",
      next: "Our team will be in touch before the date to settle the last details.",
      button: "View booking",
      labels: { reference: "Reference", date: "Date", total: "Total", deposit: "Deposit", fee: "Fee" },
    },
    submitted: {
      subject: (r) => `Request ${r} received`,
      heading: "We've received your request",
      intro: "Thank you. Your request has reached us and is now being reviewed.",
      next: "We'll come back to you within one working day with a confirmation. Nothing further is needed from you.",
      button: "View request",
      notice: "The date is not binding until we confirm it.",
      labels: { reference: "Reference", date: "Requested date", total: "Total", deposit: "Deposit", fee: "Fee" },
    },
    confirmed: {
      subject: (r) => `Order ${r} confirmed`,
      heading: "Your order is confirmed",
      intro: "We've reviewed your request and the date is now booked.",
      next: "Our team will be in touch before the date to settle the last details.",
      button: "View order",
      labels: { reference: "Reference", date: "Date", total: "Total", deposit: "Deposit", fee: "Fee" },
    },
    completed: {
      subject: (r) => `Order ${r} completed`,
      heading: "Your order is complete",
      intro: "The job is done. Thank you for choosing us.",
      next: "A summary stays available in your account. We'd be glad to hear how it went.",
      button: "View order",
      labels: { reference: "Reference", date: "Date", total: "Total", deposit: "Deposit", fee: "Fee" },
    },
    rescheduled: {
      subject: (r) => `New date for ${r}`,
      heading: "Your booking has been moved",
      intro: "We've confirmed your date change. The job now takes place on the new date.",
      button: "View order",
      labels: { reference: "Reference", date: "New date", total: "Total", deposit: "Deposit", fee: "Fee" },
    },
    date_declined: {
      subject: (r) => `Date change for ${r}`,
      heading: "Your date stays as booked",
      intro: "We're sorry, we can't fit in the date you asked for. Your booking stays on its current date.",
      next: "If another date would suit you, reply to this email or send a new request from your account.",
      button: "View order",
      labels: { reference: "Reference", date: "Date", total: "Total", deposit: "Deposit", fee: "Fee" },
    },
    cancelled: {
      subject: (r) => `Order ${r} cancelled`,
      heading: "Your order has been cancelled",
      intro: "The order has been cancelled and the slot is free again.",
      button: "View order",
      labels: { reference: "Reference", date: "Date", total: "Total", deposit: "Deposit", fee: "Cancellation fee" },
    },
  },
  ar: {
    offer: {
      subject: (r) => `عرض السعر ${r}`,
      heading: "عرض السعر جاهز",
      intro: "يمكنك تنزيل عرض السعر بصيغة PDF من مرفقات هذا البريد أو من حسابك.",
      button: "عرض الطلب",
      labels: { reference: "رقم الطلب", date: "الموعد", total: "المجموع", deposit: "العربون", fee: "رسوم الإلغاء" },
    },
    booked: {
      subject: (r) => `تم تأكيد حجزك ${r}`,
      heading: "تم تأكيد حجزك",
      intro: "شكراً لحجزك. الموعد محجوز نهائياً. تجد ملخص الخدمات والأسعار بصيغة PDF في المرفقات وفي حسابك.",
      next: "سيتواصل معك فريقنا قبل الموعد لترتيب التفاصيل الأخيرة.",
      button: "عرض الحجز",
      labels: { reference: "رقم الطلب", date: "الموعد", total: "المجموع", deposit: "العربون", fee: "الرسوم" },
    },
    submitted: {
      subject: (r) => `استلمنا طلبك ${r}`,
      heading: "استلمنا طلبك",
      intro: "شكراً لك. وصلنا طلبك وهو الآن قيد المراجعة.",
      next: "سنرد عليك بالتأكيد خلال يوم عمل واحد. لا حاجة لأي خطوة أخرى من جانبك.",
      button: "عرض الطلب",
      notice: "الموعد غير مؤكد نهائياً إلا بعد تأكيدنا.",
      labels: { reference: "رقم الطلب", date: "الموعد المطلوب", total: "المجموع", deposit: "العربون", fee: "الرسوم" },
    },
    confirmed: {
      subject: (r) => `تم تأكيد طلبك ${r}`,
      heading: "تم تأكيد طلبك",
      intro: "راجعنا طلبك وحجزنا الموعد نهائياً.",
      next: "سيتواصل معك فريقنا قبل الموعد لترتيب التفاصيل الأخيرة.",
      button: "عرض الطلب",
      labels: { reference: "رقم الطلب", date: "الموعد", total: "المجموع", deposit: "العربون", fee: "الرسوم" },
    },
    completed: {
      subject: (r) => `تم إنجاز طلبك ${r}`,
      heading: "تم إنجاز طلبك",
      intro: "انتهى العمل. شكراً لاختيارك لنا.",
      next: "تفاصيل الطلب متاحة دائماً في حسابك. يسعدنا أن نسمع رأيك.",
      button: "عرض الطلب",
      labels: { reference: "رقم الطلب", date: "الموعد", total: "المجموع", deposit: "العربون", fee: "الرسوم" },
    },
    rescheduled: {
      subject: (r) => `موعد جديد للطلب ${r}`,
      heading: "تم تغيير موعدك",
      intro: "أكّدنا طلب تغيير الموعد، وسيتم تنفيذ الطلب في الموعد الجديد.",
      button: "عرض الطلب",
      labels: { reference: "رقم الطلب", date: "الموعد الجديد", total: "المجموع", deposit: "العربون", fee: "الرسوم" },
    },
    date_declined: {
      subject: (r) => `تغيير موعد الطلب ${r}`,
      heading: "يبقى موعدك كما هو",
      intro: "نعتذر، لا يمكننا ترتيب الموعد الذي طلبته. يبقى طلبك في موعده الحالي.",
      next: "إذا كان موعد آخر يناسبك، ردّ على هذا البريد أو أرسل طلباً جديداً من حسابك.",
      button: "عرض الطلب",
      labels: { reference: "رقم الطلب", date: "الموعد", total: "المجموع", deposit: "العربون", fee: "الرسوم" },
    },
    cancelled: {
      subject: (r) => `تم إلغاء طلبك ${r}`,
      heading: "تم إلغاء طلبك",
      intro: "تم إلغاء الطلب وأصبح الموعد متاحاً من جديد.",
      button: "عرض الطلب",
      labels: { reference: "رقم الطلب", date: "الموعد", total: "المجموع", deposit: "العربون", fee: "رسوم الإلغاء" },
    },
  },
  tr: {
    offer: {
      subject: (r) => `Teklifiniz ${r}`,
      heading: "Teklifiniz hazır",
      intro: "Teklifinizi e-posta ekinden veya hesabınızdan PDF olarak indirebilirsiniz.",
      button: "Siparişi görüntüle",
      labels: { reference: "Referans", date: "Tarih", total: "Toplam", deposit: "Ön ödeme", fee: "İptal ücreti" },
    },
    booked: {
      subject: (r) => `${r} rezervasyonunuz onaylandı`,
      heading: "Rezervasyonunuz onaylandı",
      intro: "Rezervasyonunuz için teşekkürler. Tarih kesinleşti. Tüm hizmet ve fiyatların özeti ekteki PDF'te ve hesabınızda.",
      next: "Ekibimiz tarihten önce son detaylar için sizinle iletişime geçecek.",
      button: "Rezervasyonu görüntüle",
      labels: { reference: "Referans", date: "Tarih", total: "Toplam", deposit: "Ön ödeme", fee: "Ücret" },
    },
    submitted: {
      subject: (r) => `${r} talebiniz alındı`,
      heading: "Talebinizi aldık",
      intro: "Teşekkürler. Talebiniz bize ulaştı ve şimdi inceleniyor.",
      next: "Bir iş günü içinde onayla size döneceğiz. Sizden başka bir şey gerekmiyor.",
      button: "Talebi görüntüle",
      notice: "Tarih, biz onaylayana kadar kesin değildir.",
      labels: { reference: "Referans", date: "İstenen tarih", total: "Toplam", deposit: "Ön ödeme", fee: "Ücret" },
    },
    confirmed: {
      subject: (r) => `${r} siparişi onaylandı`,
      heading: "Siparişiniz onaylandı",
      intro: "Talebinizi inceledik ve tarihi kesinleştirdik.",
      next: "Ekibimiz tarihten önce son detaylar için sizinle iletişime geçecek.",
      button: "Siparişi görüntüle",
      labels: { reference: "Referans", date: "Tarih", total: "Toplam", deposit: "Ön ödeme", fee: "Ücret" },
    },
    completed: {
      subject: (r) => `${r} siparişi tamamlandı`,
      heading: "Siparişiniz tamamlandı",
      intro: "İş tamamlandı. Bizi seçtiğiniz için teşekkürler.",
      next: "Özet her zaman hesabınızda kalır. Görüşünüzü duymak isteriz.",
      button: "Siparişi görüntüle",
      labels: { reference: "Referans", date: "Tarih", total: "Toplam", deposit: "Ön ödeme", fee: "Ücret" },
    },
    rescheduled: {
      subject: (r) => `${r} için yeni tarih`,
      heading: "Randevunuz taşındı",
      intro: "Tarih değişikliğinizi onayladık. İş artık yeni tarihte yapılacak.",
      button: "Siparişi görüntüle",
      labels: { reference: "Referans", date: "Yeni tarih", total: "Toplam", deposit: "Ön ödeme", fee: "Ücret" },
    },
    date_declined: {
      subject: (r) => `${r} için tarih değişikliği`,
      heading: "Randevunuz aynı kalıyor",
      intro: "Üzgünüz, istediğiniz tarihi ayarlayamıyoruz. Siparişiniz mevcut tarihinde kalıyor.",
      next: "Başka bir tarih size uyarsa bu e-postayı yanıtlayın veya hesabınızdan yeni bir talep gönderin.",
      button: "Siparişi görüntüle",
      labels: { reference: "Referans", date: "Tarih", total: "Toplam", deposit: "Ön ödeme", fee: "Ücret" },
    },
    cancelled: {
      subject: (r) => `${r} siparişi iptal edildi`,
      heading: "Siparişiniz iptal edildi",
      intro: "Sipariş iptal edildi ve tarih yeniden müsait.",
      button: "Siparişi görüntüle",
      labels: { reference: "Referans", date: "Tarih", total: "Toplam", deposit: "Ön ödeme", fee: "İptal ücreti" },
    },
  },
};

export function orderStatusTemplate(
  payload: OrderStatusPayload,
  locale: Locale,
): RenderedTemplate {
  const copy = COPY[locale][payload.stage];
  const blocks: LayoutBlock[] = [];

  if (payload.name) blocks.push({ paragraph: greeting(payload.name, locale) });
  blocks.push({ paragraph: copy.intro });

  // The facts the customer will want to check against: reference, date, price.
  // A deposit still to pay online, on a confirmation of its own (not part of a combined booking).
  const payOnline =
    payload.payment === "online" &&
    !payload.bundle &&
    (payload.stage === "confirmed" || payload.stage === "booked") &&
    Boolean(payload.depositAmount && Number.parseFloat(payload.depositAmount) > 0);

  const facts = [`${copy.labels.reference}: ${payload.reference}`];

  if (payload.scheduledDate) {
    const date = formatCalendarDate(payload.scheduledDate, locale);
    const time = payload.scheduledTime ? ` · ${formatClockTime(payload.scheduledTime)}` : "";
    facts.push(`${copy.labels.date}: ${date}${time}`);
  }

  facts.push(`${copy.labels.total}: ${formatCurrency(payload.totalGross, locale)}`);

  // Shown only when it is money the customer still owes — a zero deposit is a
  // line that raises a question rather than answering one.
  // A service booked with others has no deposit of its own to pay: the one
  // for all of them is in the overview email.
  if (!payload.bundle && payload.depositAmount && Number.parseFloat(payload.depositAmount) > 0) {
    facts.push(`${copy.labels.deposit}: ${formatCurrency(payload.depositAmount, locale)}`);
  }

  if (payload.cancellationFee && Number.parseFloat(payload.cancellationFee) > 0) {
    facts.push(`${copy.labels.fee}: ${formatCurrency(payload.cancellationFee, locale)}`);
  }

  blocks.push({ lines: facts });

  if (payload.bundle) {
    blocks.push({ paragraph: BUNDLE_NOTE[locale](payload.bundle.reference) });
  } else if (payOnline) {
    blocks.push({ paragraph: PAY_ONLINE[locale].text });
  } else if (payload.bank && payload.bank.lines.length > 0) {
    blocks.push({ paragraph: payload.bank.intro });
    blocks.push({ lines: payload.bank.lines });
  }

  if (copy.next) blocks.push({ paragraph: copy.next });

  if (payload.url && (payOnline || copy.button)) {
    blocks.push({ button: { label: payOnline ? PAY_ONLINE[locale].button : copy.button!, url: payload.url } });
  }

  const layout: LayoutInput = {
    locale,
    heading: copy.heading,
    blocks,
    // Not "requested from your account" — this follows from a booking.
    reason: "transaction",
    ...(copy.notice ? { notice: copy.notice } : {}),
  };

  return {
    subject: copy.subject(payload.reference),
    html: renderHtml(layout),
    text: renderText(layout),
  };
}

const GREETINGS: Record<Locale, (name: string) => string> = {
  de: (n) => `Hallo ${n},`,
  en: (n) => `Hello ${n},`,
  ar: (n) => `مرحباً ${n}،`,
  tr: (n) => `Merhaba ${n},`,
};

function greeting(name: string, locale: Locale): string {
  return GREETINGS[locale](name);
}
