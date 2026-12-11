-- Update the former defaults without touching wording edited by the office.
UPDATE "content_blocks" AS blocks
SET "value" = copy.updated, "updated_at" = now()
FROM (VALUES
  ('de', 'Bis 5 Werktage vor dem vereinbarten Termin ist die Stornierung kostenfrei. Danach können anteilige Kosten für bereits reservierte Kapazitäten anfallen.', 'Sie können mit mindestens 48 Stunden Vorlauf vor Beginn der Leistung kostenlos stornieren. Bei einer Stornierung mit weniger als 48 Stunden Vorlauf kann eine Pauschale von 50 € anfallen. Es steht Ihnen ausdrücklich frei, nachzuweisen, dass kein oder ein wesentlich geringerer Schaden entstanden ist. Gesetzliche Widerrufsrechte bleiben unberührt.'),
  ('en', 'Cancellation is free of charge up to 5 working days before the agreed date. After that, a proportionate charge may apply for capacity already reserved.', 'You can cancel free of charge at least 48 hours before the service starts. If you cancel with less notice, a flat fee of €50 may apply. You may show that no loss occurred or that the actual loss was substantially lower. Statutory rights of withdrawal remain unaffected.'),
  ('ar', 'الإلغاء مجاني حتى 5 أيام عمل قبل الموعد المتّفق عليه. وبعد ذلك قد تُفرض تكاليف نسبية عن الطاقة المحجوزة.', 'يمكنك الإلغاء مجاناً قبل بدء الخدمة بـ48 ساعة على الأقل. إذا ألغيت في وقت أقرب إلى الموعد، فقد تُفرض رسوم قدرها 50 يورو. يحق لك إثبات أن الشركة لم تتكبّد أي خسارة أو أن خسارتها الفعلية أقل من المبلغ بكثير. ويظل حق العدول المقرّر قانوناً سارياً.'),
  ('tr', 'Kararlaştırılan tarihten 5 iş günü öncesine kadar iptal ücretsizdir. Sonrasında, ayrılmış kapasite için orantılı bir ücret doğabilir.', 'Hizmetin başlangıcına en az 48 saat kala ücretsiz iptal edebilirsiniz. Daha kısa süre kala iptalde 50 € sabit ücret uygulanabilir. Hiç zarar oluşmadığını veya gerçek zararın önemli ölçüde daha düşük olduğunu kanıtlayabilirsiniz. Yasal cayma hakları saklıdır.')
) AS copy(locale, previous, updated)
WHERE blocks.section = 'page-terms' AND blocks.slot = '4.body'
  AND blocks.locale = copy.locale AND blocks.value = copy.previous;
--> statement-breakpoint
UPDATE "knowledge_entries" AS knowledge
SET "answer" = copy.updated, "updated_at" = now()
FROM (VALUES
  ('de', 'Bis 12 Stunden vor dem Termin ist die Stornierung kostenlos. Danach werden der Grundpreis sowie eine Bearbeitungsgebühr von 3 % einbehalten. Stornieren kannst du selbst unter „Meine Aufträge“ — die genaue Gebühr wird dir dabei angezeigt.', 'Ab 48 Stunden Vorlauf ist die Stornierung kostenlos. Bei weniger als 48 Stunden beträgt die Stornogebühr 50 €. Sie sehen den Betrag unter „Meine Aufträge“, bevor Sie die Stornierung bestätigen.'),
  ('en', 'Cancellation is free until 12 hours before the appointment. After that the base rate plus a 3% handling fee is retained. You can cancel yourself under "My Orders", and the exact fee is shown to you before you confirm.', 'Cancellation is free with at least 48 hours’ notice. With less notice, the cancellation fee is €50. You’ll see the amount in My Orders before you confirm.'),
  ('ar', 'الإلغاء مجاني حتى 12 ساعة قبل الموعد. بعد ذلك يُحتجز السعر الأساسي إضافةً إلى رسوم معالجة بنسبة 3٪. يمكنك الإلغاء بنفسك من «طلباتي»، وسيُعرض لك المبلغ الدقيق قبل التأكيد.', 'الإلغاء مجاني قبل الموعد بـ48 ساعة على الأقل. إذا بقي أقل من 48 ساعة، فرسوم الإلغاء 50 يورو. بيظهر لك المبلغ في «طلباتي» قبل تأكيد الإلغاء.'),
  ('tr', 'İptal, randevudan 12 saat öncesine kadar ücretsizdir. Sonrasında taban ücret ve %3 işlem ücreti tahsil edilir. İptali "Siparişlerim" bölümünden kendiniz yapabilirsiniz; kesin tutar onaylamadan önce gösterilir.', 'Randevuya en az 48 saat kala iptal ücretsizdir. Daha kısa sürede iptal ücreti 50 €’dur. Onaylamadan önce tutarı Siparişlerim bölümünde görürsünüz.')
) AS copy(locale, previous, updated)
WHERE knowledge.intent = 'cancellation' AND knowledge.locale = copy.locale AND knowledge.answer = copy.previous;
--> statement-breakpoint
UPDATE "faq_entries"
SET "answer" = 'Ab 48 Stunden Vorlauf ist die Stornierung kostenlos. Bei weniger als 48 Stunden beträgt die Stornogebühr 50 €.',
    "updated_at" = now()
WHERE "locale" = 'de' AND "question" = 'Bis wann kann ich kostenlos stornieren?'
  AND "answer" = 'Bis 12 Stunden vor dem Termin ist die Stornierung kostenlos. Danach werden der Grundpreis sowie eine Bearbeitungsgebühr von 3 % einbehalten.';
