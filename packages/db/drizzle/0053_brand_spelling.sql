-- Brand spelling, prototype texts, company details, and „Sie“ in German.
-- The brand is written "m.on" (lower case), as in the logo, also inside
-- labels set in capitals; the closing label carries the logo's slogan.
UPDATE "content_blocks" SET "value" = replace("value", 'M.ON', 'm.on'), "updated_at" = now()
WHERE "value" LIKE '%M.ON%' AND "kind" <> 'image';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'move on · Go on', "updated_at" = now()
WHERE "section" = 'home' AND "slot" = 'cta.eyebrow' AND "value" = 'MOVE ON. GO ON.';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'{{company.name}} {{company.legalForm}}\n{{company.address}}\nDeutschland', "updated_at" = now()
WHERE "section" = 'page-imprint' AND "slot" = '1.body' AND "locale" = 'de' AND "value" LIKE '%Kurfürstendamm%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'{{company.name}} {{company.legalForm}}\n{{company.address}}\nGermany', "updated_at" = now()
WHERE "section" = 'page-imprint' AND "slot" = '1.body' AND "locale" = 'en' AND "value" LIKE '%Kurfürstendamm%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'{{company.name}} {{company.legalForm}}\n{{company.address}}\nألمانيا', "updated_at" = now()
WHERE "section" = 'page-imprint' AND "slot" = '1.body' AND "locale" = 'ar' AND "value" LIKE '%Kurfürstendamm%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'{{company.name}} {{company.legalForm}}\n{{company.address}}\nAlmanya', "updated_at" = now()
WHERE "section" = 'page-imprint' AND "slot" = '1.body' AND "locale" = 'tr' AND "value" LIKE '%Kurfürstendamm%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'Geschäftsführung: {{company.managingDirector}}', "updated_at" = now()
WHERE "section" = 'page-imprint' AND "slot" = '2.body' AND "locale" = 'de' AND ("value" LIKE '%noch einzutragen%' OR "value" LIKE '%to be completed%' OR "value" LIKE '%يُستكمل لاحقاً%' OR "value" LIKE '%tamamlanacak%');--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'Managing director: {{company.managingDirector}}', "updated_at" = now()
WHERE "section" = 'page-imprint' AND "slot" = '2.body' AND "locale" = 'en' AND ("value" LIKE '%noch einzutragen%' OR "value" LIKE '%to be completed%' OR "value" LIKE '%يُستكمل لاحقاً%' OR "value" LIKE '%tamamlanacak%');--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'الإدارة: {{company.managingDirector}}', "updated_at" = now()
WHERE "section" = 'page-imprint' AND "slot" = '2.body' AND "locale" = 'ar' AND ("value" LIKE '%noch einzutragen%' OR "value" LIKE '%to be completed%' OR "value" LIKE '%يُستكمل لاحقاً%' OR "value" LIKE '%tamamlanacak%');--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'Genel müdür: {{company.managingDirector}}', "updated_at" = now()
WHERE "section" = 'page-imprint' AND "slot" = '2.body' AND "locale" = 'tr' AND ("value" LIKE '%noch einzutragen%' OR "value" LIKE '%to be completed%' OR "value" LIKE '%يُستكمل لاحقاً%' OR "value" LIKE '%tamamlanacak%');--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'Telefon: {{company.phone}}\nE-Mail: {{company.email}}', "updated_at" = now()
WHERE "section" = 'page-imprint' AND "slot" = '3.body' AND "locale" = 'de' AND "value" LIKE '%0800 123%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'Phone: {{company.phone}}\nEmail: {{company.email}}', "updated_at" = now()
WHERE "section" = 'page-imprint' AND "slot" = '3.body' AND "locale" = 'en' AND "value" LIKE '%0800 123%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'الهاتف: {{company.phone}}\nالبريد الإلكتروني: {{company.email}}', "updated_at" = now()
WHERE "section" = 'page-imprint' AND "slot" = '3.body' AND "locale" = 'ar' AND "value" LIKE '%0800 123%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'Telefon: {{company.phone}}\nE-posta: {{company.email}}', "updated_at" = now()
WHERE "section" = 'page-imprint' AND "slot" = '3.body' AND "locale" = 'tr' AND "value" LIKE '%0800 123%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'Handelsregister: {{company.register}}\nUSt-IdNr. gemäß § 27a UStG: {{company.vatId}}', "updated_at" = now()
WHERE "section" = 'page-imprint' AND "slot" = '4.body' AND "locale" = 'de' AND ("value" LIKE '%noch einzutragen%' OR "value" LIKE '%to be completed%' OR "value" LIKE '%يُستكمل لاحقاً%' OR "value" LIKE '%tamamlanacak%');--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'Commercial register: {{company.register}}\nVAT ID pursuant to § 27a UStG: {{company.vatId}}', "updated_at" = now()
WHERE "section" = 'page-imprint' AND "slot" = '4.body' AND "locale" = 'en' AND ("value" LIKE '%noch einzutragen%' OR "value" LIKE '%to be completed%' OR "value" LIKE '%يُستكمل لاحقاً%' OR "value" LIKE '%tamamlanacak%');--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'السجل التجاري: {{company.register}}\nرقم ضريبة القيمة المضافة وفق المادة 27أ من قانون ضريبة المبيعات: {{company.vatId}}', "updated_at" = now()
WHERE "section" = 'page-imprint' AND "slot" = '4.body' AND "locale" = 'ar' AND ("value" LIKE '%noch einzutragen%' OR "value" LIKE '%to be completed%' OR "value" LIKE '%يُستكمل لاحقاً%' OR "value" LIKE '%tamamlanacak%');--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'Ticaret sicili: {{company.register}}\n§ 27a UStG uyarınca KDV no: {{company.vatId}}', "updated_at" = now()
WHERE "section" = 'page-imprint' AND "slot" = '4.body' AND "locale" = 'tr' AND ("value" LIKE '%noch einzutragen%' OR "value" LIKE '%to be completed%' OR "value" LIKE '%يُستكمل لاحقاً%' OR "value" LIKE '%tamamlanacak%');--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'{{company.name}} {{company.legalForm}}, {{company.address}}. Kontakt: {{company.email}}', "updated_at" = now()
WHERE "section" = 'page-privacy' AND "slot" = '1.body' AND "locale" = 'de' AND "value" LIKE '%Kurfürstendamm%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'{{company.name}} {{company.legalForm}}, {{company.address}}. Contact: {{company.email}}', "updated_at" = now()
WHERE "section" = 'page-privacy' AND "slot" = '1.body' AND "locale" = 'en' AND "value" LIKE '%Kurfürstendamm%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'{{company.name}} {{company.legalForm}}، {{company.address}}. للتواصل: {{company.email}}', "updated_at" = now()
WHERE "section" = 'page-privacy' AND "slot" = '1.body' AND "locale" = 'ar' AND "value" LIKE '%Kurfürstendamm%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'{{company.name}} {{company.legalForm}}, {{company.address}}. İletişim: {{company.email}}', "updated_at" = now()
WHERE "section" = 'page-privacy' AND "slot" = '1.body' AND "locale" = 'tr' AND "value" LIKE '%Kurfürstendamm%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'{{company.name}} {{company.legalForm}}\nHandelsregister: {{company.register}}\nUSt-IdNr.: {{company.vatId}}', "updated_at" = now()
WHERE "section" = 'page-legal-cookie' AND "slot" = 'card.1.lines' AND "locale" = 'de' AND "value" LIKE '%123456%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'{{company.name}} {{company.legalForm}}\nCommercial register: {{company.register}}\nVAT ID: {{company.vatId}}', "updated_at" = now()
WHERE "section" = 'page-legal-cookie' AND "slot" = 'card.1.lines' AND "locale" = 'en' AND "value" LIKE '%123456%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'{{company.name}} {{company.legalForm}}\nالسجل التجاري: {{company.register}}\nرقم ضريبة القيمة المضافة: {{company.vatId}}', "updated_at" = now()
WHERE "section" = 'page-legal-cookie' AND "slot" = 'card.1.lines' AND "locale" = 'ar' AND "value" LIKE '%123456%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'{{company.name}} {{company.legalForm}}\nTicaret sicili: {{company.register}}\nKDV no: {{company.vatId}}', "updated_at" = now()
WHERE "section" = 'page-legal-cookie' AND "slot" = 'card.1.lines' AND "locale" = 'tr' AND "value" LIKE '%123456%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'Adresse: {{company.address}}\nE-Mail: {{company.email}}\nTel.: {{company.phone}}', "updated_at" = now()
WHERE "section" = 'page-legal-cookie' AND "slot" = 'card.2.lines' AND "locale" = 'de' AND "value" LIKE '%Müllerstraße%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'Address: {{company.address}}\nEmail: {{company.email}}\nTel: {{company.phone}}', "updated_at" = now()
WHERE "section" = 'page-legal-cookie' AND "slot" = 'card.2.lines' AND "locale" = 'en' AND "value" LIKE '%Müllerstraße%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'العنوان: {{company.address}}\nالبريد الإلكتروني: {{company.email}}\nالهاتف: {{company.phone}}', "updated_at" = now()
WHERE "section" = 'page-legal-cookie' AND "slot" = 'card.2.lines' AND "locale" = 'ar' AND "value" LIKE '%Müllerstraße%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'Adres: {{company.address}}\nE-posta: {{company.email}}\nTel: {{company.phone}}', "updated_at" = now()
WHERE "section" = 'page-legal-cookie' AND "slot" = 'card.2.lines' AND "locale" = 'tr' AND "value" LIKE '%Müllerstraße%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = replace("value", 'support@moveongo.de', '{{company.email}}'), "updated_at" = now()
WHERE "section" = 'page-privacy' AND "slot" = '6.body';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'Geben Sie Beispielangaben ein und sehen Sie, wie sich der Preis zusammensetzt. Ihren verbindlichen Festpreis berechnen Sie anschließend im Buchungsrechner.', "updated_at" = now()
WHERE "section" = 'page-pricing' AND "slot" = 'estimate.subline' AND "locale" = 'de' AND "value" LIKE '%Vertragsassistent%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'Enter sample details and see how the price is put together. You then get your binding fixed price in the booking calculator.', "updated_at" = now()
WHERE "section" = 'page-pricing' AND "slot" = 'estimate.subline' AND "locale" = 'en' AND "value" LIKE '%contract builder%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'أدخل بيانات تجريبية لترى كيف يتكوّن السعر. بعد ذلك تحصل على سعرك الثابت المُلزم في حاسبة الحجز.', "updated_at" = now()
WHERE "section" = 'page-pricing' AND "slot" = 'estimate.subline' AND "locale" = 'ar' AND "value" LIKE '%مُنشئ العقود%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = E'Örnek bilgileri girin ve fiyatın nasıl oluştuğunu görün. Bağlayıcı sabit fiyatınızı ardından rezervasyon hesaplayıcısında alırsınız.', "updated_at" = now()
WHERE "section" = 'page-pricing' AND "slot" = 'estimate.subline' AND "locale" = 'tr' AND "value" LIKE '%sözleşme oluşturucu%';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = '1.000+', "updated_at" = now()
WHERE "slot" = 'stats.1.value' AND "locale" IN ('de', 'tr') AND "value" = '1,000+';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Melden Sie sich an, um Ihre Aufträge zu verwalten, Ihre Checkliste anzupassen und Ihr Team direkt zu erreichen.', "updated_at" = now() WHERE "section" = 'auth' AND "slot" = 'panel.body' AND "locale" = 'de' AND "value" = 'Melde dich an, um deine Aufträge zu verwalten, deine Checkliste anzupassen und dein Team direkt zu erreichen.';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = '6. Ihre Rechte', "updated_at" = now() WHERE "section" = 'page-privacy' AND "slot" = '6.title' AND "locale" = 'de' AND "value" = '6. Deine Rechte';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Für Sie & Ihr Zuhause', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'welcome.private.tag' AND "locale" = 'de' AND "value" = 'Für dich & dein Zuhause';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Ein visuelles Inventar Ihres Zuhauses', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'welcome.private.point1' AND "locale" = 'de' AND "value" = 'Ein visuelles Inventar deines Zuhauses';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Genau die Hilfe, die Sie brauchen', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'welcome.private.point2' AND "locale" = 'de' AND "value" = 'Genau die Hilfe, die du brauchst';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Für Ihr Unternehmen', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'welcome.business.tag' AND "locale" = 'de' AND "value" = 'Für dein Unternehmen';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Büros, Läden und Gewerbeflächen. Wählen Sie Ihre Leistungen und vereinbaren Sie eine Besichtigung.', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'welcome.business.desc' AND "locale" = 'de' AND "value" = 'Büros, Läden und Gewerbeflächen. Wähle deine Leistungen und vereinbare eine Besichtigung.';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Ihre Kontodaten, wiederverwendet', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'welcome.business.point1' AND "locale" = 'de' AND "value" = 'Deine Kontodaten, wiederverwendet';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Sagen Sie uns, für wen Sie buchen. Wir bauen den passenden Plan gemeinsam – Schritt für Schritt.', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'steps.type.lead' AND "locale" = 'de' AND "value" = 'Sag uns, für wen du buchst. Wir bauen den passenden Plan gemeinsam – Schritt für Schritt.';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Wählen Sie die Leistungen, die Sie brauchen. Wir bringen sie in einem Plan zusammen.', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'steps.services.lead' AND "locale" = 'de' AND "value" = 'Wähle die Leistungen, die du brauchst. Wir bringen sie in einem Plan zusammen.';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Einmal anmelden. Ihre Angaben nutzen wir für die Besichtigung.', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'steps.account.lead' AND "locale" = 'de' AND "value" = 'Einmal anmelden. Deine Angaben nutzen wir für die Besichtigung.';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Wählen Sie Ihre Adressen. Wir zeigen sie auf der Karte; die Fahrstrecke berechnen wir mit dem Preis.', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'steps.address.lead' AND "locale" = 'de' AND "value" = 'Wähle deine Adressen. Wir zeigen sie auf der Karte; die Fahrstrecke berechnen wir mit dem Preis.';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Wählen Sie Tag und Ankunftsfenster, die für Sie passen.', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'steps.schedule.lead' AND "locale" = 'de' AND "value" = 'Wähle Tag und Ankunftsfenster, die für dich passen.';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Nehmen Sie sich einen Moment und prüfen Sie alles, bevor Sie weitermachen.', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'steps.review.lead' AND "locale" = 'de' AND "value" = 'Nimm dir einen Moment und prüfe alles, bevor du weitermachst.';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Prüfen Sie Ihre Rechnungsdaten und wählen Sie, wie Sie bezahlen möchten.', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'steps.payment.lead' AND "locale" = 'de' AND "value" = 'Prüfe deine Rechnungsdaten und wähle, wie du bezahlen möchtest.';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Zusätzlicher Schutz für Ihre Sachen während des Umzugs.', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'extras.insurance.desc' AND "locale" = 'de' AND "value" = 'Zusätzlicher Schutz für deine Sachen während des Umzugs.';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Wir packen und schützen Ihre Sachen fachgerecht.', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'extras.packing.desc' AND "locale" = 'de' AND "value" = 'Wir packen und schützen deine Sachen fachgerecht.';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Ihr', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'steps.account.title1' AND "locale" = 'de' AND "value" = 'Dein';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Geschäftskonto.', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'steps.account.title2' AND "locale" = 'de' AND "value" = 'Geschäftskonto.';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Zeigen Sie uns die', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'steps.photos.title1' AND "locale" = 'de' AND "value" = 'Zeig uns die';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'kleinen Details.', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'steps.photos.title2' AND "locale" = 'de' AND "value" = 'kleinen Details.';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Ihr Plan. Bereit', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'steps.review.title1' AND "locale" = 'de' AND "value" = 'Dein Plan. Bereit';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'zur Prüfung.', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'steps.review.title2' AND "locale" = 'de' AND "value" = 'zur Prüfung.';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Finden wir', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'steps.schedule.title1' AND "locale" = 'de' AND "value" = 'Lass uns einen';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'einen Termin.', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'steps.schedule.title2' AND "locale" = 'de' AND "value" = 'Termin finden.';--> statement-breakpoint
UPDATE "content_blocks" SET "value" = 'Ihr Plan.', "updated_at" = now() WHERE "section" = 'planner' AND "slot" = 'steps.review.title1' AND "locale" = 'de' AND "value" = 'Dein Plan.';
