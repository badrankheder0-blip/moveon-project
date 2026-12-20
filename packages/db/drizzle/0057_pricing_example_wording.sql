-- The pricing page's worked example (priced live since 0056) said "Diesen
-- Preis sichern" and "Endgültiger Schätzpreis", and asked visitors to "enter
-- sample details" in a box that takes none. It is an example; the button now
-- leads to the visitor's own price. Only rows still holding the shipped
-- wording change: text an editor wrote in "Inhalte" is left as it is.
UPDATE "content_blocks" AS c
SET "value" = v."new_value", "updated_at" = now()
FROM (VALUES
  ('estimate.eyebrow', 'de', 'Sofort-Testrechner', 'Beispielrechnung'),
  ('estimate.eyebrow', 'en', 'Instant Sandbox', 'Worked example'),
  ('estimate.eyebrow', 'ar', 'مختبر فوري', 'مثال محسوب'),
  ('estimate.eyebrow', 'tr', 'Anında Deneme', 'Örnek hesaplama'),
  ('estimate.headline', 'de', 'Testen Sie unseren Kostenrechner', 'So setzt sich ein Preis zusammen'),
  ('estimate.headline', 'en', 'Try Our Cost Estimation Sandbox', 'How a price is made up'),
  ('estimate.headline', 'ar', 'جرّب مختبر تقدير التكاليف لدينا', 'هكذا يتكوّن السعر'),
  ('estimate.headline', 'tr', 'Maliyet Tahmin Aracımızı Deneyin', 'Bir fiyat nasıl oluşur'),
  ('estimate.subline', 'de', 'Geben Sie Beispielangaben ein und sehen Sie, wie sich der Preis zusammensetzt. Ihren verbindlichen Festpreis berechnen Sie anschließend im Buchungsrechner.', 'Ein Beispiel zu aktuellen Preisen: 2 Zimmer, 15 km, Aufzug auf beiden Seiten. Ihren verbindlichen Festpreis berechnen Sie mit Ihren eigenen Angaben im Buchungsrechner.'),
  ('estimate.subline', 'en', 'Enter sample details and see how the price is put together. You then get your binding fixed price in the booking calculator.', 'An example at today''s prices: 2 rooms, 15 km, a lift at both ends. Calculate your binding fixed price from your own details in the booking calculator.'),
  ('estimate.subline', 'ar', 'أدخل بيانات تجريبية لترى كيف يتكوّن السعر. بعد ذلك تحصل على سعرك الثابت المُلزم في حاسبة الحجز.', 'مثال بالأسعار الحالية: غرفتان، 15 كم، مصعد في الطرفين. احسب سعرك الثابت المُلزم ببياناتك أنت في حاسبة الحجز.'),
  ('estimate.subline', 'tr', 'Örnek bilgileri girin ve fiyatın nasıl oluştuğunu görün. Bağlayıcı sabit fiyatınızı ardından rezervasyon hesaplayıcısında alırsınız.', 'Güncel fiyatlarla bir örnek: 2 oda, 15 km, her iki tarafta asansör. Bağlayıcı sabit fiyatınızı kendi bilgilerinizle rezervasyon hesaplayıcısında hesaplayın.'),
  ('estimate.panel.title', 'de', 'Geschätzte Gesamtsumme', 'Preis für dieses Beispiel'),
  ('estimate.panel.title', 'en', 'Estimated Total', 'Price for this example'),
  ('estimate.panel.title', 'ar', 'الإجمالي التقديري', 'السعر لهذا المثال'),
  ('estimate.panel.title', 'tr', 'Tahmini Toplam', 'Bu örneğin fiyatı'),
  ('estimate.total.label', 'de', 'Endgültiger Schätzpreis', 'Gesamt inkl. MwSt.'),
  ('estimate.total.label', 'en', 'Final Estimated Price', 'Total incl. VAT'),
  ('estimate.total.label', 'ar', 'السعر التقديري النهائي', 'الإجمالي شامل الضريبة'),
  ('estimate.total.label', 'tr', 'Nihai Tahmini Fiyat', 'KDV dahil toplam'),
  ('estimate.cta', 'de', 'Diesen Preis sichern', 'Eigenen Preis berechnen'),
  ('estimate.cta', 'en', 'Lock-In This Price', 'Calculate your own price'),
  ('estimate.cta', 'ar', 'ثبّت هذا السعر', 'احسب سعرك'),
  ('estimate.cta', 'tr', 'Bu Fiyatı Sabitle', 'Kendi fiyatınızı hesaplayın')
) AS v("slot", "locale", "old_value", "new_value")
WHERE c."section" = 'page-pricing' AND c."slot" = v."slot" AND c."locale" = v."locale" AND c."value" = v."old_value";
