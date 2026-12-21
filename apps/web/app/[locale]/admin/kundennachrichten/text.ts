import { defineText, type TextFn } from "@/lib/admin/text";

/** The Customer messages screen's words, in the four dashboard languages. */
export const TEXT = defineText({
  title: { de: "Kundennachrichten", en: "Customer messages", ar: "رسائل الزبائن", tr: "Müşteri mesajları" },
  sub: {
    de: "Nachrichten, die bei jedem Schritt automatisch verschickt werden, nach Kategorien geordnet. Schalten Sie sie ein, wählen Sie die Kanäle, bearbeiten Sie den Text – oder schreiben Sie eigene Nachrichten.",
    en: "Messages that go out automatically at each step, grouped by category. Turn them on, choose the channels, edit the text — or write messages of your own.",
    ar: "رسائل تُرسل تلقائياً في كل مرحلة، مرتّبة حسب الفئات. فعّلها، واختر القنوات، وعدّل النص، أو اكتب رسائلك الخاصة.",
    tr: "Her adımda otomatik gönderilen mesajlar, kategorilere göre gruplanmış. Açın, kanalları seçin, metni düzenleyin ya da kendi mesajlarınızı yazın.",
  },
  note: {
    de: "E-Mails gehen über Ihren Mailserver raus. SMS und WhatsApp brauchen erst einen angebundenen Anbieter. „Test senden“ schickt die Nachricht an Ihre eigene E-Mail-Adresse.",
    en: "Emails go out through your mail server. SMS and WhatsApp need a connected provider first. “Send test” emails the message to your own address.",
    ar: "تُرسل رسائل البريد الإلكتروني عبر خادم البريد لديك. أما SMS وWhatsApp فيلزمهما ربط مزوّد أولاً. زر «إرسال رسالة تجريبية» يرسل الرسالة إلى بريدك الإلكتروني.",
    tr: "E-postalar posta sunucunuz üzerinden gider. SMS ve WhatsApp için önce bir sağlayıcı bağlanmalıdır. “Test gönder” mesajı kendi e-posta adresinize yollar.",
  },

  // The six built-in messages' titles.
  t_booking_confirmed: { de: "Buchung bestätigt", en: "Booking confirmed", ar: "تأكيد الحجز", tr: "Rezervasyon onaylandı" },
  t_reminder: { de: "Erinnerung am Vortag", en: "Reminder the day before", ar: "تذكير قبل يوم", tr: "Bir gün önce hatırlatma" },
  t_crew_on_way: { de: "Team ist unterwegs", en: "Crew on the way", ar: "الفريق في الطريق", tr: "Ekip yolda" },
  t_invoice_sent: { de: "Rechnung versendet", en: "Invoice sent", ar: "إرسال الفاتورة", tr: "Fatura gönderildi" },
  t_payment_reminder: { de: "Zahlungserinnerung", en: "Payment reminder", ar: "تذكير بالدفع", tr: "Ödeme hatırlatması" },
  t_review_request: { de: "Bitte um Bewertung", en: "Review request", ar: "طلب تقييم", tr: "Değerlendirme isteği" },
  // Sent by the invoices screen without a template of their own: named here for the "recently sent" list.
  t_dunning_notice: { de: "Mahnung", en: "Dunning notice", ar: "إنذار بالدفع", tr: "İhtarname" },
  t_invoice_cancelled: { de: "Rechnung storniert", en: "Invoice cancelled", ar: "إلغاء الفاتورة", tr: "Fatura iptal edildi" },

  // When a message goes out, per trigger.
  w_booking_confirmed: { de: "Direkt nach der Bestätigung der Buchung", en: "Right after the booking is confirmed", ar: "فور تأكيد الحجز", tr: "Rezervasyon onaylanır onaylanmaz" },
  w_day_before: { de: "Einen Tag vorher, um 18:00", en: "One day before, at 18:00", ar: "قبل يوم، الساعة 18:00", tr: "Bir gün önce, saat 18:00’de" },
  w_crew_on_way: {
    de: "Wenn das Team losfährt (noch nicht automatisch)",
    en: "When the crew sets off (not automatic yet)",
    ar: "عند انطلاق الفريق (ليس تلقائياً بعد)",
    tr: "Ekip yola çıktığında (henüz otomatik değil)",
  },
  w_invoice_sent: { de: "Wenn eine Rechnung versendet wird", en: "When an invoice is sent", ar: "عند إرسال الفاتورة", tr: "Fatura gönderildiğinde" },
  w_invoice_overdue: { de: "7 Tage nach Fälligkeit", en: "7 days after the due date", ar: "بعد 7 أيام من تاريخ الاستحقاق", tr: "Vade tarihinden 7 gün sonra" },
  w_after_service: { de: "Einen Tag nach dem Einsatz", en: "One day after the service", ar: "بعد يوم من الخدمة", tr: "Hizmetten bir gün sonra" },

  ch_email: { de: "E-Mail", en: "Email", ar: "بريد إلكتروني", tr: "E-posta" },
  ch_sms: { de: "SMS", en: "SMS", ar: "SMS", tr: "SMS" },
  ch_whatsapp: { de: "WhatsApp", en: "WhatsApp", ar: "WhatsApp", tr: "WhatsApp" },
  provider: { de: "Anbieter nötig", en: "provider needed", ar: "يلزم ربط مزوّد", tr: "sağlayıcı gerekli" },
  channels: { de: "Kanäle", en: "Channels", ar: "القنوات", tr: "Kanallar" },
  emailOnly: {
    de: "Zurzeit wird nur per E-Mail wirklich zugestellt; SMS und WhatsApp werden gespeichert und gehen raus, sobald ein Anbieter angebunden ist.",
    en: "Today only email is actually delivered; SMS and WhatsApp are kept and go out once a provider is connected.",
    ar: "حالياً يُرسل البريد الإلكتروني فقط فعلياً؛ أما SMS وWhatsApp فتُحفظ وتُرسل بعد ربط مزوّد.",
    tr: "Şu anda yalnızca e-posta gerçekten iletiliyor; SMS ve WhatsApp kaydedilir ve bir sağlayıcı bağlandığında gönderilir.",
  },
  noEmailWarn: {
    de: "Ohne E-Mail wird diese Nachricht zurzeit nicht zugestellt.",
    en: "Without email, this message is not delivered for now.",
    ar: "من دون البريد الإلكتروني لن تصل هذه الرسالة حالياً.",
    tr: "E-posta olmadan bu mesaj şimdilik iletilmez.",
  },
  subject: { de: "Betreff", en: "Subject", ar: "الموضوع", tr: "Konu" },
  body: { de: "Nachricht", en: "Message", ar: "الرسالة", tr: "Mesaj" },
  insert: { de: "Einfügen", en: "Insert", ar: "إدراج", tr: "Ekle" },
  preview: { de: "VORSCHAU", en: "PREVIEW", ar: "معاينة", tr: "ÖNİZLEME" },
  log: { de: "ZULETZT GESENDET", en: "SENT RECENTLY", ar: "أُرسلت مؤخراً", tr: "SON GÖNDERİLENLER" },
  logEmpty: { de: "Noch nichts gesendet.", en: "Nothing sent yet.", ar: "لم يُرسل شيء بعد.", tr: "Henüz bir şey gönderilmedi." },
  lang: { de: "Sprache der Nachricht", en: "Message language", ar: "لغة الرسالة", tr: "Mesaj dili" },
  test: { de: "Test senden", en: "Send test", ar: "إرسال رسالة تجريبية", tr: "Test gönder" },
  testSent: { de: "Testnachricht an {email} gesendet.", en: "Test message sent to {email}.", ar: "أُرسلت الرسالة التجريبية إلى {email}.", tr: "Test mesajı {email} adresine gönderildi." },
  testFailed: { de: "Die Testnachricht konnte nicht gesendet werden.", en: "The test message could not be sent.", ar: "تعذّر إرسال الرسالة التجريبية.", tr: "Test mesajı gönderilemedi." },
  testNoEmail: { de: "Für einen Test muss E-Mail als Kanal gewählt sein.", en: "Turn on Email to send a test.", ar: "فعّل البريد الإلكتروني لإرسال رسالة تجريبية.", tr: "Test göndermek için E-postayı açın." },
  testAfterPublish: {
    de: "Ein Test ist möglich, sobald die Nachricht veröffentlicht ist.",
    en: "You can send a test once the message is published.",
    ar: "يمكنك إرسال رسالة تجريبية بعد نشر الرسالة.",
    tr: "Mesaj yayınlandıktan sonra test gönderebilirsiniz.",
  },
  edited: { de: "Noch nicht veröffentlicht", en: "Not published yet", ar: "لم يُنشر بعد", tr: "Henüz yayınlanmadı" },
  st_test: { de: "Test", en: "Test", ar: "تجريبية", tr: "Test" },
  st_failed: { de: "Fehlgeschlagen", en: "Failed", ar: "فشلت", tr: "Başarısız" },
  ago_m: { de: "{n} Min.", en: "{n} min", ar: "{n, plural, zero {0 دقيقة} one {دقيقة} two {دقيقتان} few {# دقائق} many {# دقيقة} other {# دقيقة}}", tr: "{n} dk" },
  ago_h: { de: "{n} Std.", en: "{n} h", ar: "{n, plural, zero {0 ساعة} one {ساعة} two {ساعتان} few {# ساعات} many {# ساعة} other {# ساعة}}", tr: "{n} sa" },
  ago_d: { de: "{n} T.", en: "{n} d", ar: "{n, plural, zero {0 يوم} one {يوم} two {يومان} few {# أيام} many {# يوماً} other {# يوم}}", tr: "{n} g" },
  saveFailed: { de: "Das konnte nicht gespeichert werden.", en: "That could not be saved.", ar: "تعذّر الحفظ.", tr: "Kaydedilemedi." },
  loadFailed: { de: "Die Vorlagen konnten nicht geladen werden.", en: "The templates could not be loaded.", ar: "تعذّر تحميل القوالب.", tr: "Şablonlar yüklenemedi." },

  // Categories and the office's own messages.
  newCategory: { de: "+ Neue Kategorie", en: "+ New category", ar: "+ فئة جديدة", tr: "+ Yeni kategori" },
  newMessage: { de: "+ Neue Nachricht", en: "+ New message", ar: "+ رسالة جديدة", tr: "+ Yeni mesaj" },
  rename: { de: "Umbenennen", en: "Rename", ar: "إعادة التسمية", tr: "Yeniden adlandır" },
  done: { de: "Fertig", en: "Done", ar: "تم", tr: "Tamam" },
  delete: { de: "Löschen", en: "Delete", ar: "حذف", tr: "Sil" },
  uncategorised: { de: "Ohne Kategorie", en: "Uncategorised", ar: "بدون فئة", tr: "Kategorisiz" },
  emptyCategory: { de: "Noch keine Nachrichten in dieser Kategorie.", en: "No messages in this category yet.", ar: "لا توجد رسائل في هذه الفئة بعد.", tr: "Bu kategoride henüz mesaj yok." },
  custom: { de: "Eigene", en: "Custom", ar: "مخصّصة", tr: "Özel" },
  categoryName: { de: "Name der Kategorie", en: "Category name", ar: "اسم الفئة", tr: "Kategori adı" },
  messageName: { de: "Name der Nachricht", en: "Message name", ar: "اسم الرسالة", tr: "Mesaj adı" },
  category: { de: "Kategorie", en: "Category", ar: "الفئة", tr: "Kategori" },
  trigger: { de: "Wann wird sie gesendet?", en: "When does it go out?", ar: "متى تُرسل؟", tr: "Ne zaman gönderilir?" },
  systemFixed: {
    de: "Standardnachricht: Name und Zeitpunkt sind fest, die Kategorie können Sie wählen.",
    en: "Built-in message: its name and timing are fixed; you can choose its category.",
    ar: "رسالة أساسية: اسمها وتوقيتها ثابتان، ويمكنك اختيار فئتها.",
    tr: "Hazır mesaj: adı ve zamanı sabittir; kategorisini seçebilirsiniz.",
  },
  offHint: {
    de: "Ausgeschaltet: Diese Nachricht wird erst verschickt, wenn Sie sie einschalten.",
    en: "Switched off: this message is only sent once you turn it on.",
    ar: "متوقفة: لن تُرسل هذه الرسالة إلا بعد تفعيلها.",
    tr: "Kapalı: bu mesaj ancak siz açtığınızda gönderilir.",
  },
  deleteCategoryAsk: {
    de: "Kategorie „{name}“ löschen? Ihre Nachrichten bleiben erhalten und stehen danach unter „Ohne Kategorie“.",
    en: "Delete the category “{name}”? Its messages are kept and move to “Uncategorised”.",
    ar: "حذف الفئة «{name}»؟ ستبقى رسائلها محفوظة وتنتقل إلى «بدون فئة».",
    tr: "“{name}” kategorisi silinsin mi? Mesajları korunur ve “Kategorisiz” bölümüne taşınır.",
  },
  deleteMessageAsk: { de: "Nachricht „{name}“ löschen?", en: "Delete the message “{name}”?", ar: "حذف الرسالة «{name}»؟", tr: "“{name}” mesajı silinsin mi?" },
  errChannel: { de: "Wählen Sie mindestens einen Kanal.", en: "Choose at least one channel.", ar: "اختر قناة واحدة على الأقل.", tr: "En az bir kanal seçin." },
  errName: { de: "Ein Name auf Deutsch ist Pflicht.", en: "A German name is required.", ar: "الاسم بالألمانية مطلوب.", tr: "Almanca bir ad zorunludur." },
  errBody: { de: "Der Text auf Deutsch ist Pflicht.", en: "The German text is required.", ar: "النص بالألمانية مطلوب.", tr: "Almanca metin zorunludur." },
  errSubject: {
    de: "Ein Betreff auf Deutsch ist Pflicht, solange E-Mail an ist.",
    en: "A German subject is required while email is on.",
    ar: "الموضوع بالألمانية مطلوب ما دام البريد الإلكتروني مفعّلاً.",
    tr: "E-posta açıkken Almanca bir konu zorunludur.",
  },

  // What a new category or message starts with.
  newCategoryName: { de: "Neue Kategorie", en: "New category", ar: "فئة جديدة", tr: "Yeni kategori" },
  newMessageName: { de: "Neue Nachricht", en: "New message", ar: "رسالة جديدة", tr: "Yeni mesaj" },
  newSubject: { de: "Neuigkeiten zu Ihrer Buchung {ref}", en: "News about your booking {ref}", ar: "جديد بخصوص حجزك {ref}", tr: "{ref} numaralı rezervasyonunuz hakkında" },
  newBody: {
    de: "Hallo {name},\n\nhier steht Ihre Nachricht.\n\nIhr m.on Team",
    en: "Hello {name},\n\nyour message goes here.\n\nYour m.on team",
    ar: "مرحباً {name}،\n\nاكتب رسالتك هنا.\n\nفريق m.on",
    tr: "Merhaba {name},\n\nmesajınız buraya gelecek.\n\nm.on ekibiniz",
  },
});

export type Tx = TextFn<typeof TEXT>;
