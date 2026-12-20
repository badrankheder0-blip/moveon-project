/**
 * The assistant's knowledge base, in all four languages the product offers.
 *
 * Each intent appears once per locale. Keywords are what a customer would
 * actually type, including misspellings and colloquial forms — "storno" as
 * well as "Stornierung", "كم سعر" as well as "التكلفة".
 *
 * Figures the office sets in the dashboard are never written out here: an
 * answer names them as `{{cancel.hours}}`, `{{cancel.fee}}`,
 * `{{deposit.percent}}`, `{{lead.hours}}`, `{{zones.list}}`, `{{services.list}}` or `{{company.email}}`, and the chat
 * fills them from the settings when it answers (apps/api chat/answer-facts.ts),
 * so the assistant can never promise terms the booking no longer has.
 *
 * German addresses the customer as „Sie“; Arabic is Modern Standard Arabic.
 */

export interface KnowledgeSeed {
  intent: string;
  priority: number;
  translations: Record<
    "de" | "en" | "ar" | "tr",
    { keywords: string[]; question: string; answer: string }
  >;
}

export const KNOWLEDGE: KnowledgeSeed[] = [
  {
    intent: "pricing",
    priority: 3,
    translations: {
      de: {
        keywords: ["preis", "kosten", "kostet", "teuer", "angebot", "rechner", "berechnen", "tarif", "euro"],
        question: "Was kostet ein Umzug?",
        answer:
          "Der Preis hängt von der Leistung, dem Umfang (Fläche oder einzelne Möbel), den Etagen " +
          "ohne Aufzug, der Entfernung und den gewählten Zusatzleistungen ab. Im Buchungsplaner " +
          "sehen Sie jede Position mit ihrem Betrag, bevor Sie buchen. Ein Konto brauchen Sie dafür nicht.",
      },
      en: {
        keywords: ["price", "cost", "costs", "expensive", "quote", "calculator", "calculate", "rate", "euro"],
        question: "What does a move cost?",
        answer:
          "The price depends on the service, the scope (area or individual pieces of furniture), " +
          "floors without a lift, the distance and the extras you choose. The booking planner " +
          "shows every line with its amount before you book. You do not need an account for that.",
      },
      ar: {
        keywords: ["سعر", "السعر", "تكلفة", "التكلفة", "كم", "غالي", "عرض", "حاسبة", "احسب", "تسعيرة", "يورو"],
        question: "كم تكلفة النقل؟",
        answer:
          "يعتمد السعر على الخدمة، وحجم العمل (المساحة أو قطع الأثاث المختارة)، والطوابق دون مصعد، " +
          "والمسافة، والخدمات الإضافية التي تختارها. يعرض لك مخطِّط الحجز كل بند مع مبلغه قبل أن تحجز، " +
          "ولا تحتاج إلى حساب لذلك.",
      },
      tr: {
        keywords: ["fiyat", "maliyet", "ne kadar", "tutar", "pahalı", "teklif", "hesaplayıcı", "hesapla", "euro"],
        question: "Taşınma ne kadar tutar?",
        answer:
          "Fiyat; hizmete, kapsama (alan veya tek tek mobilyalar), asansörsüz katlara, mesafeye ve " +
          "seçtiğiniz ek hizmetlere bağlıdır. Rezervasyon planlayıcısı, rezervasyon yapmadan önce her " +
          "kalemi tutarıyla gösterir. Bunun için hesap gerekmez.",
      },
    },
  },
  {
    intent: "cancellation",
    priority: 4,
    translations: {
      de: {
        keywords: ["storno", "stornierung", "stornieren", "absagen", "abbrechen", "kündigen", "gebühr", "rücktritt"],
        question: "Bis wann kann ich kostenlos stornieren?",
        answer:
          "Bis {{cancel.hours}} Stunden vor dem Termin stornieren Sie kostenlos. Danach beträgt die " +
          "Stornogebühr {{cancel.fee}}. Den genauen Betrag sehen Sie unter „Meine Buchungen“, bevor Sie " +
          "die Stornierung bestätigen. Was Sie darüber hinaus schon bezahlt haben, erstatten wir Ihnen.",
      },
      en: {
        keywords: ["cancel", "cancellation", "cancelling", "call off", "fee", "withdraw", "refund"],
        question: "Until when can I cancel free of charge?",
        answer:
          "You can cancel free of charge up to {{cancel.hours}} hours before the appointment. After that, " +
          "the cancellation fee is {{cancel.fee}}. You will see the exact amount under \"My bookings\" " +
          "before you confirm. Anything you have paid beyond the fee is refunded to you.",
      },
      ar: {
        keywords: ["الغاء", "إلغاء", "الإلغاء", "الالغاء", "الغي", "ألغي", "رسوم", "تراجع", "استرداد", "كنسل"],
        question: "حتى متى يمكنني الإلغاء مجانًا؟",
        answer:
          "يمكنك الإلغاء مجانًا حتى {{cancel.hours}} ساعة قبل الموعد، وبعد ذلك تبلغ رسوم الإلغاء " +
          "{{cancel.fee}}. يظهر لك المبلغ الدقيق في «حجوزاتي» قبل أن تؤكد الإلغاء، ونعيد إليك ما دفعته " +
          "زيادةً على الرسوم.",
      },
      tr: {
        keywords: ["iptal", "iptal etmek", "vazgeç", "ücret", "iade"],
        question: "Ne zamana kadar ücretsiz iptal edebilirim?",
        answer:
          "Randevudan {{cancel.hours}} saat öncesine kadar ücretsiz iptal edebilirsiniz. Sonrasında iptal " +
          "ücreti {{cancel.fee}} olur. Onaylamadan önce kesin tutarı \"Rezervasyonlarım\" altında görürsünüz. " +
          "Ücretin üzerinde ödediğiniz tutarı size iade ederiz.",
      },
    },
  },
  {
    intent: "service_area",
    priority: 2,
    translations: {
      de: {
        keywords: ["gebiet", "gebiete", "einsatzgebiet", "tätig", "wo", "region", "stadt", "nrw", "nordrhein", "deutschlandweit", "umkreis", "entfernung"],
        question: "In welchem Gebiet sind Sie tätig?",
        answer:
          "Unsere Einsatzgebiete: {{zones.list}}. Alle Adressen einer Buchung – bei einem Umzug auch " +
          "das Ziel – müssen in einem dieser Gebiete liegen. Der Buchungsplaner prüft das gleich bei " +
          "der Eingabe. Für eine Adresse außerhalb schreiben Sie uns gern über das Kontaktformular.",
      },
      en: {
        keywords: ["area", "where", "region", "city", "nrw", "germany", "radius", "distance", "operate"],
        question: "Which areas do you serve?",
        answer:
          "Our service areas: {{zones.list}}. Every address of a booking – for a move, the destination " +
          "too – has to lie in one of these areas. The booking planner checks this as you enter it. " +
          "For an address outside them, please write to us through the contact form.",
      },
      ar: {
        keywords: ["منطقة", "المناطق", "اين", "أين", "مدينة", "ألمانيا", "المانيا", "نطاق", "تغطية", "مسافة"],
        question: "ما المناطق التي تخدمونها؟",
        answer:
          "مناطق عملنا: {{zones.list}}. ويجب أن تقع جميع عناوين الحجز داخل إحدى هذه المناطق، بما في ذلك " +
          "وجهة النقل. ويتحقق مخطِّط الحجز من ذلك عند إدخال العنوان. وإن كان عنوانك خارجها فراسلنا عبر " +
          "نموذج التواصل.",
      },
      tr: {
        keywords: ["bölge", "nerede", "şehir", "almanya", "mesafe", "hizmet alanı"],
        question: "Hangi bölgelerde hizmet veriyorsunuz?",
        answer:
          "Hizmet bölgelerimiz: {{zones.list}}. Bir rezervasyonun tüm adresleri – taşınmada varış adresi " +
          "de – bu bölgelerden birinde olmalıdır. Rezervasyon planlayıcısı bunu adresi girerken kontrol " +
          "eder. Bölge dışındaki bir adres için bize iletişim formu üzerinden yazabilirsiniz.",
      },
    },
  },
  {
    intent: "account_needed",
    priority: 2,
    translations: {
      de: {
        keywords: ["konto", "account", "registrieren", "anmelden", "login", "notwendig", "brauche"],
        question: "Brauche ich ein Konto?",
        answer:
          "Zum Planen und für den Preis nicht. Erst zum Buchen legen Sie ein kostenloses Konto an – " +
          "direkt im letzten Schritt. Ihre Angaben bleiben dabei erhalten, Sie müssen nichts erneut eingeben.",
      },
      en: {
        keywords: ["account", "register", "sign up", "login", "needed", "required"],
        question: "Do I need an account?",
        answer:
          "Not for planning or for the price. You create a free account only to book, right in the last " +
          "step. Everything you entered is kept, so nothing has to be typed twice.",
      },
      ar: {
        keywords: ["حساب", "تسجيل", "اشتراك", "دخول", "ضروري", "لازم"],
        question: "هل أحتاج إلى حساب؟",
        answer:
          "لا تحتاج إليه للتخطيط ولا لمعرفة السعر. تنشئ حسابًا مجانيًا عند الحجز فقط، في الخطوة الأخيرة " +
          "مباشرة، وتبقى بياناتك كما هي فلا تُعيد إدخال شيء.",
      },
      tr: {
        keywords: ["hesap", "kayıt", "üyelik", "giriş", "gerekli"],
        question: "Hesap açmam gerekir mi?",
        answer:
          "Planlamak ve fiyatı görmek için gerekmez. Ücretsiz hesabı yalnızca rezervasyon için, doğrudan son " +
          "adımda açarsınız. Girdiğiniz bilgiler korunur, hiçbir şeyi tekrar girmeniz gerekmez.",
      },
    },
  },
  {
    intent: "deposit",
    priority: 3,
    translations: {
      de: {
        keywords: ["anzahlung", "vorauszahlung", "zahlen", "bezahlen", "zahlung", "überweisung", "rechnung"],
        question: "Wie funktioniert die Anzahlung?",
        answer:
          "Mit der Bestätigung Ihrer Buchung wird eine Anzahlung von {{deposit.percent}} des Gesamtpreises " +
          "fällig. Haben Sie mehrere Leistungen zusammen gebucht, zahlen Sie sie nur einmal für alle. Den " +
          "Restbetrag zahlen Sie nach Abschluss der Leistung; dafür erhalten Sie eine Rechnung. Ihren " +
          "Zahlungsstand sehen Sie jederzeit unter „Meine Buchungen“.",
      },
      en: {
        keywords: ["deposit", "advance", "pay", "payment", "transfer", "invoice", "upfront"],
        question: "How does the deposit work?",
        answer:
          "Once your booking is confirmed, a deposit of {{deposit.percent}} of the total is due. If you " +
          "booked several services together, you pay it only once for all of them. The rest is paid after " +
          "the job is done, against an invoice. You can see what has been paid at any time under \"My bookings\".",
      },
      ar: {
        keywords: ["دفعة", "الدفعة", "الدفعة الأولى", "عربون", "مقدم", "دفع", "الدفع", "تحويل", "فاتورة", "سداد"],
        question: "كيف تعمل الدفعة الأولى؟",
        answer:
          "عند تأكيد حجزك تُستحق دفعة أولى نسبتها {{deposit.percent}} من السعر الإجمالي. وإذا حجزت عدة " +
          "خدمات معًا فإنك تدفعها مرة واحدة لجميعها. أمّا المبلغ المتبقي فتدفعه بعد إتمام الخدمة، وتصلك " +
          "به فاتورة. ويمكنك متابعة حالة الدفع في أي وقت من «حجوزاتي».",
      },
      tr: {
        keywords: ["ön ödeme", "kapora", "peşinat", "ödeme", "öde", "havale", "fatura"],
        question: "Ön ödeme nasıl işliyor?",
        answer:
          "Rezervasyonunuz onaylandığında toplam tutarın {{deposit.percent}} kadarı ön ödeme olarak " +
          "ödenir. Birden fazla hizmeti birlikte ayırttıysanız ön ödemeyi hepsi için yalnızca bir kez " +
          "yaparsınız. Kalan tutarı iş bittikten sonra fatura ile ödersiniz. Ödeme durumunuzu istediğiniz " +
          "zaman \"Rezervasyonlarım\" altında görebilirsiniz.",
      },
    },
  },
  {
    intent: "services",
    priority: 1,
    translations: {
      de: {
        keywords: ["leistung", "leistungen", "angebot", "service", "was macht", "umzug", "renovierung", "reinigung", "entrümpelung", "entsorgung"],
        question: "Welche Leistungen bieten Sie an?",
        answer:
          "Unsere Leistungen: {{services.list}} – für Privat- und Geschäftskunden. Sie " +
          "können sie in einer Buchung kombinieren, zum Beispiel Umzug und Reinigung der alten Wohnung; " +
          "die Anzahlung zahlen Sie dann nur einmal.",
      },
      en: {
        keywords: ["service", "services", "offer", "what do you do", "moving", "renovation", "cleaning", "clearance", "disposal"],
        question: "What services do you offer?",
        answer:
          "Our services: {{services.list}} – for private and business customers. You " +
          "can combine them in one booking, for example a move plus cleaning of the old home; you then " +
          "pay the deposit only once.",
      },
      ar: {
        keywords: ["خدمات", "خدمة", "تقدمون", "ماذا", "نقل", "ترميم", "تنظيف", "إفراغ", "افراغ", "تخلص"],
        question: "ما الخدمات التي تقدّمونها؟",
        answer:
          "خدماتنا: {{services.list}}، للأفراد والشركات. ويمكنك الجمع بينها في حجز " +
          "واحد، مثل النقل مع تنظيف المنزل القديم، وعندها تدفع الدفعة الأولى مرة واحدة فقط.",
      },
      tr: {
        keywords: ["hizmet", "hizmetler", "sunuyorsunuz", "nakliye", "tadilat", "temizlik", "boşaltma", "tasfiye"],
        question: "Hangi hizmetleri sunuyorsunuz?",
        answer:
          "Hizmetlerimiz: {{services.list}} – bireysel ve kurumsal müşteriler için. " +
          "Bunları tek bir rezervasyonda birleştirebilirsiniz, örneğin taşınma ve eski evin temizliği; " +
          "ön ödemeyi de yalnızca bir kez yaparsınız.",
      },
    },
  },
  {
    intent: "booking_date",
    priority: 2,
    translations: {
      de: {
        keywords: ["termin", "datum", "wann", "verfügbar", "frei", "buchen", "kalender", "vorlauf"],
        question: "Wie schnell bekomme ich einen Termin?",
        answer:
          "Wir brauchen mindestens {{lead.hours}} Stunden Vorlauf. Im Buchungsplaner sehen Sie direkt, " +
          "welche Tage noch frei sind; belegte Tage, Ruhetage und Feiertage sind nicht wählbar. Sie wählen " +
          "dazu ein zweistündiges Ankunftsfenster.",
      },
      en: {
        keywords: ["date", "appointment", "when", "available", "free", "book", "calendar", "notice"],
        question: "How quickly can I get an appointment?",
        answer:
          "We need at least {{lead.hours}} hours' notice. The booking planner shows which days are still " +
          "free; booked days, closing days and public holidays cannot be chosen. You also pick a two-hour " +
          "arrival window.",
      },
      ar: {
        keywords: ["موعد", "تاريخ", "متى", "متاح", "فاضي", "حجز", "تقويم", "مهلة"],
        question: "متى يمكنني الحصول على موعد؟",
        answer:
          "نحتاج إلى مهلة لا تقل عن {{lead.hours}} ساعة. ويعرض لك مخطِّط الحجز الأيام المتاحة مباشرة، " +
          "أمّا الأيام المحجوزة وأيام العطلة والعطل الرسمية فلا يمكن اختيارها. وتختار كذلك نافذة وصول مدتها ساعتان.",
      },
      tr: {
        keywords: ["randevu", "tarih", "ne zaman", "müsait", "boş", "rezervasyon", "takvim"],
        question: "Ne kadar sürede randevu alabilirim?",
        answer:
          "En az {{lead.hours}} saat önceden haber gerekir. Rezervasyon planlayıcısı hangi günlerin boş " +
          "olduğunu doğrudan gösterir; dolu günler, kapalı günler ve resmî tatiller seçilemez. Ayrıca iki " +
          "saatlik bir varış aralığı seçersiniz.",
      },
    },
  },
  {
    intent: "contact",
    priority: 1,
    translations: {
      de: {
        keywords: ["kontakt", "telefon", "email", "mail", "erreichen", "anrufen", "mitarbeiter", "mensch", "sprechen"],
        question: "Wie erreiche ich Sie?",
        answer:
          "Per E-Mail an {{company.email}} oder telefonisch unter {{company.phone}}. Sie können hier im " +
          "Chat auch nach einem Mitarbeiter fragen – dann übernimmt jemand aus dem Team das Gespräch persönlich.",
      },
      en: {
        keywords: ["contact", "phone", "email", "mail", "reach", "call", "human", "person", "speak", "agent"],
        question: "How can I reach you?",
        answer:
          "By email at {{company.email}} or by phone on {{company.phone}}. You can also ask for a person " +
          "right here in the chat, and someone from the team will take over the conversation.",
      },
      ar: {
        keywords: ["تواصل", "اتصال", "هاتف", "ايميل", "بريد", "موظف", "شخص", "أتحدث", "اتحدث"],
        question: "كيف أتواصل معكم؟",
        answer:
          "عبر البريد الإلكتروني {{company.email}} أو بالهاتف على الرقم {{company.phone}}. ويمكنك أيضًا " +
          "طلب موظف هنا في المحادثة، فيتولى أحد أفراد الفريق الحديث معك شخصيًا.",
      },
      tr: {
        keywords: ["iletişim", "telefon", "eposta", "mail", "ulaşmak", "aramak", "insan", "kişi", "görüşmek"],
        question: "Size nasıl ulaşabilirim?",
        answer:
          "{{company.email}} adresine e-posta ile veya {{company.phone}} numaralı telefondan. Ayrıca burada " +
          "sohbette bir yetkili isteyebilirsiniz; ekipten biri görüşmeyi devralır.",
      },
    },
  },
  {
    intent: "packing_material",
    priority: 2,
    translations: {
      de: {
        keywords: ["karton", "kartons", "verpackung", "material", "einpacken", "packen", "umzugskarton"],
        question: "Stellen Sie Kartons und Verpackungsmaterial?",
        answer:
          "Ja. Den Verpackungsservice inklusive Material wählen Sie im Buchungsplaner als Zusatzleistung. " +
          "Möchten Sie selbst packen, geben Sie die Zahl Ihrer Umzugskartons im Inventar an.",
      },
      en: {
        keywords: ["box", "boxes", "packing", "material", "pack", "wrap", "carton"],
        question: "Do you provide boxes and packing material?",
        answer:
          "Yes. You choose the packing service, material included, as an extra in the booking planner. " +
          "If you prefer to pack yourself, enter the number of your moving boxes in the inventory.",
      },
      ar: {
        keywords: ["كرتون", "صناديق", "تغليف", "مواد", "تعبئة", "أغلف"],
        question: "هل توفّرون الصناديق ومواد التغليف؟",
        answer:
          "نعم. تختار خدمة التغليف شاملةً المواد كخدمة إضافية في مخطِّط الحجز. وإن كنت تفضّل التعبئة " +
          "بنفسك، فأدخل عدد صناديق النقل لديك في قائمة الأغراض.",
      },
      tr: {
        keywords: ["koli", "kutu", "ambalaj", "malzeme", "paketleme"],
        question: "Koli ve ambalaj malzemesi sağlıyor musunuz?",
        answer:
          "Evet. Malzeme dahil paketleme hizmetini rezervasyon planlayıcısında ek hizmet olarak seçersiniz. " +
          "Kendiniz paketlemek isterseniz koli sayınızı eşya listesine girin.",
      },
    },
  },
  {
    intent: "insurance",
    priority: 2,
    translations: {
      de: {
        keywords: ["versicherung", "versichert", "schaden", "haftung", "beschädigt", "kaputt", "transportversicherung"],
        question: "Sind meine Möbel versichert?",
        answer:
          "Die gesetzliche Haftung ist immer enthalten. Im Buchungsplaner können Sie zusätzlich eine " +
          "Transportversicherung dazubuchen. Sollte doch etwas beschädigt werden, melden Sie es bitte in " +
          "Ihrer Buchung unter „Meine Buchungen“ über „Schaden melden“ – so ist es dokumentiert.",
      },
      en: {
        keywords: ["insurance", "insured", "damage", "liability", "broken", "damaged", "cover"],
        question: "Is my furniture insured?",
        answer:
          "Statutory liability is always included. In the booking planner you can add transport insurance " +
          "on top. If something is damaged anyway, please report it in your booking under \"My bookings\" " +
          "with \"Report damage\" so that it is documented.",
      },
      ar: {
        keywords: ["تأمين", "مؤمن", "ضرر", "مسؤولية", "كسر", "تلف", "تعويض"],
        question: "هل أثاثي مؤمَّن؟",
        answer:
          "المسؤولية القانونية مشمولة دائمًا، ويمكنك إضافة تأمين النقل في مخطِّط الحجز. وإذا تعرّض شيء " +
          "للتلف رغم ذلك، فيُرجى الإبلاغ عنه من حجزك في «حجوزاتي» عبر «الإبلاغ عن ضرر» ليكون موثّقًا.",
      },
      tr: {
        keywords: ["sigorta", "sigortalı", "hasar", "sorumluluk", "kırık", "zarar"],
        question: "Eşyalarım sigortalı mı?",
        answer:
          "Yasal sorumluluk her zaman dahildir. Rezervasyon planlayıcısında ek olarak nakliye sigortası " +
          "ekleyebilirsiniz. Yine de bir hasar olursa lütfen \"Rezervasyonlarım\" altındaki rezervasyonunuzda " +
          "\"Hasar bildir\" ile bildirin; böylece kayıt altına alınır.",
      },
    },
  },
];
