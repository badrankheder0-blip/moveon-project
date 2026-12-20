import type { Localized } from "@mon/db/schema";

/**
 * The six built-in customer messages, as the admin prototype ships them:
 * when each goes out, the channels it starts with and its words in the four
 * site languages. Written to `message_templates` the first time the screen is
 * opened; from then on the office's edits are what is sent. Messages the
 * office writes itself live only in the table ("custom:<uuid>").
 */

export const TEMPLATE_KEYS = [
  "booking_confirmed",
  "reminder",
  "crew_on_way",
  "invoice_sent",
  "payment_reminder",
  "review_request",
] as const;

export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export const isTemplateKey = (key: string): key is TemplateKey => (TEMPLATE_KEYS as readonly string[]).includes(key);

/** A message the office wrote itself is stored as "custom:<uuid>". */
export const CUSTOM_PREFIX = "custom:";

export const CHANNELS = ["email", "sms", "whatsapp"] as const;
export type Channel = (typeof CHANNELS)[number];

/**
 * When a message goes out. Every message, built-in or written by the office,
 * has one; everything enabled on a trigger is sent when it fires.
 *
 *  - booking_confirmed: an order is confirmed, or a quote is accepted;
 *  - day_before: from 18:00 Berlin time the day before a confirmed job;
 *  - crew_on_way: no event fires it yet (the crew app has no "set off" step);
 *  - invoice_sent: the Invoices screen's "Send";
 *  - invoice_overdue: seven days after an unpaid invoice fell due;
 *  - after_service: a day after the job was completed, without a review yet.
 */
export const TRIGGERS = ["booking_confirmed", "day_before", "crew_on_way", "invoice_sent", "invoice_overdue", "after_service"] as const;
export type Trigger = (typeof TRIGGERS)[number];

export const isTrigger = (value: string): value is Trigger => (TRIGGERS as readonly string[]).includes(value);

/** The variables a template may use, in the order the editor offers them. */
export const VARIABLES = ["name", "ref", "service", "date", "time", "total", "invoice", "due", "link", "bank"] as const;

/**
 * The four built-in categories, seeded by migration 0023 with these ids. They
 * can be renamed, never deleted.
 */
export const SYSTEM_CATEGORY_IDS = {
  booking: "a1c0f5e2-6b1d-4c7e-9a10-000000000001",
  dayOfService: "a1c0f5e2-6b1d-4c7e-9a10-000000000002",
  invoices: "a1c0f5e2-6b1d-4c7e-9a10-000000000003",
  afterService: "a1c0f5e2-6b1d-4c7e-9a10-000000000004",
} as const;

export const SYSTEM_CATEGORY_DEFAULTS: { id: string; name: Required<Localized>; sortOrder: number }[] = [
  { id: SYSTEM_CATEGORY_IDS.booking, name: { de: "Buchung", en: "Booking", ar: "الحجز", tr: "Rezervasyon" }, sortOrder: 1 },
  { id: SYSTEM_CATEGORY_IDS.dayOfService, name: { de: "Am Tag des Einsatzes", en: "Day of service", ar: "يوم الخدمة", tr: "Hizmet günü" }, sortOrder: 2 },
  { id: SYSTEM_CATEGORY_IDS.invoices, name: { de: "Rechnungen & Zahlungen", en: "Invoices & payments", ar: "الفواتير والدفعات", tr: "Faturalar ve ödemeler" }, sortOrder: 3 },
  { id: SYSTEM_CATEGORY_IDS.afterService, name: { de: "Nach dem Einsatz", en: "After the service", ar: "بعد الخدمة", tr: "Hizmetten sonra" }, sortOrder: 4 },
];

export interface TemplateDefault {
  isEnabled: boolean;
  channels: Channel[];
  subject: Required<Localized>;
  body: Required<Localized>;
  categoryId: string;
  /** Fixed for a built-in message. */
  trigger: Trigger;
  isSystem: true;
  sortOrder: number;
}

export const TEMPLATE_DEFAULTS: Record<TemplateKey, TemplateDefault> = {
  booking_confirmed: {
    categoryId: SYSTEM_CATEGORY_IDS.booking,
    trigger: "booking_confirmed",
    isSystem: true,
    sortOrder: 1,
    isEnabled: true,
    channels: ["email", "whatsapp"],
    subject: {
      de: "Ihre Buchung {ref} ist bestätigt",
      en: "Your booking {ref} is confirmed",
      tr: "{ref} numaralı rezervasyonunuz onaylandı",
      ar: "تم تأكيد حجزك {ref}",
    },
    body: {
      de: "Hallo {name},\n\nvielen Dank! Ihre Buchung {ref} ist bestätigt.\n{service} am {date}, {time}.\nGesamtpreis: {total}.\n\nAlle Details finden Sie in Ihrem Konto: {link}\n\nIhr m.on Team",
      en: "Hello {name},\n\nthank you! Your booking {ref} is confirmed.\n{service} on {date}, {time}.\nTotal: {total}.\n\nYou'll find every detail in your account: {link}\n\nYour m.on team",
      tr: "Merhaba {name},\n\nteşekkür ederiz! {ref} numaralı rezervasyonunuz onaylandı.\n{service}: {date}, {time}.\nToplam tutar: {total}.\n\nTüm ayrıntıları hesabınızda bulabilirsiniz: {link}\n\nm.on ekibiniz",
      ar: "مرحباً {name}،\n\nشكراً لك! تم تأكيد حجزك {ref}.\n{service} يوم {date}، {time}.\nالمبلغ الإجمالي: {total}.\n\nتجد كل التفاصيل في حسابك: {link}\n\nفريق m.on",
    },
  },
  reminder: {
    categoryId: SYSTEM_CATEGORY_IDS.dayOfService,
    trigger: "day_before",
    isSystem: true,
    sortOrder: 2,
    isEnabled: true,
    channels: ["sms", "whatsapp"],
    subject: {
      de: "Morgen ist es so weit",
      en: "See you tomorrow",
      tr: "Yarın görüşüyoruz",
      ar: "نراك غداً",
    },
    body: {
      de: "Hallo {name}, morgen kommen wir zu Ihnen: {service}, {time}. Bitte halten Sie den Eingang frei. Fragen? Antworten Sie einfach auf diese Nachricht.",
      en: "Hello {name}, we'll see you tomorrow: {service}, {time}. Please keep the entrance clear. Questions? Just reply to this message.",
      tr: "Merhaba {name}, yarın yanınızdayız: {service}, {time}. Lütfen girişi boş tutun. Sorunuz mu var? Bu mesajı yanıtlamanız yeterli.",
      ar: "مرحباً {name}، نأتيك غداً: {service}، {time}. يرجى إبقاء المدخل فارغاً. لديك سؤال؟ ردّ على هذه الرسالة مباشرة.",
    },
  },
  crew_on_way: {
    categoryId: SYSTEM_CATEGORY_IDS.dayOfService,
    trigger: "crew_on_way",
    isSystem: true,
    sortOrder: 3,
    isEnabled: true,
    channels: ["sms", "whatsapp"],
    subject: {
      de: "Wir sind unterwegs",
      en: "We're on our way",
      tr: "Yoldayız",
      ar: "نحن في الطريق",
    },
    body: {
      de: "Hallo {name}, Ihr m.on Team ist jetzt unterwegs zu Ihnen. Ihre Buchung: {link}",
      en: "Hello {name}, your m.on crew is on the way now. Your booking: {link}",
      tr: "Merhaba {name}, m.on ekibiniz şu anda yola çıktı. Rezervasyonunuz: {link}",
      ar: "مرحباً {name}، فريق m.on في الطريق إليك الآن. حجزك: {link}",
    },
  },
  invoice_sent: {
    categoryId: SYSTEM_CATEGORY_IDS.invoices,
    trigger: "invoice_sent",
    isSystem: true,
    sortOrder: 4,
    isEnabled: true,
    channels: ["email"],
    subject: {
      de: "Ihre Rechnung {invoice}",
      en: "Your invoice {invoice}",
      tr: "Faturanız {invoice}",
      ar: "فاتورتك {invoice}",
    },
    body: {
      de: "Hallo {name},\n\nanbei erhalten Sie Ihre Rechnung {invoice} über {total}, zahlbar bis {due}. Sie finden sie auch in Ihrem Konto: {link}\n\nVielen Dank für Ihr Vertrauen!\nIhr m.on Team",
      en: "Hello {name},\n\nhere is your invoice {invoice} for {total}, due on {due}. You'll also find it in your account: {link}\n\nThank you for choosing us!\nYour m.on team",
      tr: "Merhaba {name},\n\n{total} tutarındaki {invoice} numaralı faturanız ektedir, son ödeme tarihi {due}. Faturayı hesabınızda da bulabilirsiniz: {link}\n\nBizi tercih ettiğiniz için teşekkürler!\nm.on ekibiniz",
      ar: "مرحباً {name}،\n\nإليك فاتورتك {invoice} بمبلغ {total}، تستحق الدفع في {due}. تجدها أيضاً في حسابك: {link}\n\nشكراً لثقتك بنا!\nفريق m.on",
    },
  },
  payment_reminder: {
    categoryId: SYSTEM_CATEGORY_IDS.invoices,
    trigger: "invoice_overdue",
    isSystem: true,
    sortOrder: 5,
    isEnabled: false,
    channels: ["email"],
    subject: {
      de: "Zahlungserinnerung {invoice}",
      en: "Payment reminder {invoice}",
      tr: "Ödeme hatırlatması {invoice}",
      ar: "تذكير بالدفع {invoice}",
    },
    body: {
      de: "Hallo {name},\n\nzu unserer Rechnung {invoice} über {total} (fällig am {due}) haben wir noch keinen Zahlungseingang gesehen. Bitte überweisen Sie den Betrag in den nächsten Tagen. Falls Sie bereits gezahlt haben, betrachten Sie diese Nachricht bitte als gegenstandslos.\n\nIhr m.on Team",
      en: "Hello {name},\n\nwe haven't received payment for invoice {invoice} of {total} (due {due}) yet. Please transfer the amount in the next few days. If you have already paid, please ignore this message.\n\nYour m.on team",
      tr: "Merhaba {name},\n\n{total} tutarındaki {invoice} numaralı faturanız (son ödeme tarihi {due}) için henüz ödeme almadık. Lütfen tutarı önümüzdeki birkaç gün içinde havale edin. Ödemeyi zaten yaptıysanız bu mesajı dikkate almayın.\n\nm.on ekibiniz",
      ar: "مرحباً {name}،\n\nلم يصلنا بعد دفع الفاتورة {invoice} بمبلغ {total} (المستحقة في {due}). يرجى تحويل المبلغ خلال الأيام القادمة. إذا كنت قد دفعت بالفعل، فتجاهل هذه الرسالة.\n\nفريق m.on",
    },
  },
  review_request: {
    categoryId: SYSTEM_CATEGORY_IDS.afterService,
    trigger: "after_service",
    isSystem: true,
    sortOrder: 6,
    isEnabled: true,
    channels: ["email", "whatsapp"],
    subject: {
      de: "Wie war Ihr Termin mit m.on?",
      en: "How did we do?",
      tr: "m.on ile randevunuz nasıldı?",
      ar: "كيف كانت تجربتك مع m.on؟",
    },
    body: {
      de: "Hallo {name},\n\ndanke, dass Sie uns gewählt haben! Wie zufrieden waren Sie? Ihre Bewertung hilft uns sehr: {link}\n\nIhr m.on Team",
      en: "Hello {name},\n\nthank you for choosing us! How did we do? Your review helps us a lot: {link}\n\nYour m.on team",
      tr: "Merhaba {name},\n\nbizi tercih ettiğiniz için teşekkürler! Ne kadar memnun kaldınız? Değerlendirmeniz bize çok yardımcı olur: {link}\n\nm.on ekibiniz",
      ar: "مرحباً {name}،\n\nشكراً لاختيارك لنا! ما مدى رضاك عن الخدمة؟ تقييمك يساعدنا كثيراً: {link}\n\nفريق m.on",
    },
  },
};
