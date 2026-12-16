CREATE TABLE "catalog_sets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room" text NOT NULL,
	"name" text NOT NULL,
	"name_i18n" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "catalog_sets_room_idx" ON "catalog_sets" USING btree ("room","sort_order");
--> statement-breakpoint
-- Ready-made room sets, built from the catalogue pieces by their German names.
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'living', 'Wohnzimmer klein', '{"en": "Small living room", "ar": "غرفة معيشة صغيرة", "tr": "Küçük oturma odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Sofa (2-Sitzer)',1,0),('Couchtisch',1,1),('TV-Schrank',1,2),('Fernseher',1,3),('Teppich',1,4),('Umzugskarton',5,5)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'living' AND "name" = 'Wohnzimmer klein');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'living', 'Wohnzimmer mittel', '{"en": "Medium living room", "ar": "غرفة معيشة متوسطة", "tr": "Orta boy oturma odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Sofa (3-Sitzer)',1,0),('Sessel',1,1),('Couchtisch',1,2),('TV-Schrank',1,3),('Fernseher',1,4),('Bücherregal',1,5),('Stehlampe',1,6),('Teppich',1,7),('Umzugskarton',10,8)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'living' AND "name" = 'Wohnzimmer mittel');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'living', 'Wohnzimmer groß', '{"en": "Large living room", "ar": "غرفة معيشة كبيرة", "tr": "Büyük oturma odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Ecksofa',1,0),('Sessel',2,1),('Couchtisch',1,2),('Wohnwand',1,3),('Fernseher',1,4),('Vitrine',1,5),('Sideboard',1,6),('Stehlampe',1,7),('Teppich',1,8),('Zimmerpflanze',2,9),('Umzugskarton',15,10)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  2
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'living' AND "name" = 'Wohnzimmer groß');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'bedroom', 'Schlafzimmer für 1 Person', '{"en": "Bedroom for one", "ar": "غرفة نوم لشخص", "tr": "Tek kişilik yatak odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Bett (Einzel)',1,0),('Matratze',1,1),('Nachttisch',1,2),('Kleiderschrank (2-türig)',1,3),('Umzugskarton',5,4)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'bedroom' AND "name" = 'Schlafzimmer für 1 Person');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'bedroom', 'Schlafzimmer für 2 Personen', '{"en": "Bedroom for two", "ar": "غرفة نوم لشخصين", "tr": "İki kişilik yatak odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Bett (Doppel)',1,0),('Matratze',2,1),('Nachttisch',2,2),('Kleiderschrank (4-türig)',1,3),('Kommode',1,4),('Spiegel',1,5),('Umzugskarton',10,6)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'bedroom' AND "name" = 'Schlafzimmer für 2 Personen');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'bedroom', 'Schlafzimmer groß', '{"en": "Large bedroom", "ar": "غرفة نوم كبيرة", "tr": "Büyük yatak odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Bett (Doppel)',1,0),('Matratze',2,1),('Nachttisch',2,2),('Kleiderschrank (4-türig)',1,3),('Kommode',1,4),('Schminktisch',1,5),('Sessel',1,6),('Fernseher',1,7),('Teppich',1,8),('Umzugskarton',15,9)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  2
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'bedroom' AND "name" = 'Schlafzimmer groß');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'kids', 'Babyzimmer', '{"en": "Nursery", "ar": "غرفة طفل رضيع", "tr": "Bebek odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Kinderbett',1,0),('Wickelkommode',1,1),('Kleiderschrank (2-türig)',1,2),('Spielzeugkiste',1,3),('Umzugskarton',4,4)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'kids' AND "name" = 'Babyzimmer');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'kids', 'Kinderzimmer', '{"en": "Child''s room", "ar": "غرفة طفل", "tr": "Çocuk odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Bett (Einzel)',1,0),('Matratze',1,1),('Kleiderschrank (2-türig)',1,2),('Schreibtisch',1,3),('Bürostuhl',1,4),('Kinderregal',1,5),('Spielzeugkiste',1,6),('Umzugskarton',6,7)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'kids' AND "name" = 'Kinderzimmer');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'kids', 'Zimmer für 2 Kinder', '{"en": "Room for two children", "ar": "غرفة لطفلين", "tr": "İki çocuklu oda"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Hochbett',1,0),('Matratze',2,1),('Kleiderschrank (2-türig)',2,2),('Schreibtisch',1,3),('Kinderregal',2,4),('Spielzeugkiste',2,5),('Teppich',1,6),('Umzugskarton',10,7)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  2
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'kids' AND "name" = 'Zimmer für 2 Kinder');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'guest', 'Gästezimmer mit Schlafsofa', '{"en": "Guest room with sofa bed", "ar": "غرفة ضيوف مع كنبة سرير", "tr": "Çekyatlı misafir odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Schlafsofa',1,0),('Kommode',1,1),('Umzugskarton',2,2)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'guest' AND "name" = 'Gästezimmer mit Schlafsofa');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'guest', 'Gästezimmer', '{"en": "Guest room", "ar": "غرفة ضيوف", "tr": "Misafir odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Bett (Einzel)',1,0),('Matratze',1,1),('Kleiderschrank (2-türig)',1,2),('Kommode',1,3),('Umzugskarton',3,4)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'guest' AND "name" = 'Gästezimmer');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'guest', 'Gästezimmer mit Doppelbett', '{"en": "Guest room with double bed", "ar": "غرفة ضيوف بسرير مزدوج", "tr": "Çift kişilik yataklı misafir odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Bett (Doppel)',1,0),('Matratze',2,1),('Kleiderschrank (2-türig)',1,2),('Kommode',1,3),('Spiegel',1,4),('Umzugskarton',4,5)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  2
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'guest' AND "name" = 'Gästezimmer mit Doppelbett');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'office', 'Arbeitsecke', '{"en": "Work corner", "ar": "زاوية مكتب", "tr": "Çalışma köşesi"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Schreibtisch',1,0),('Bürostuhl',1,1),('Monitor / Computer',1,2),('Umzugskarton',3,3)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'office' AND "name" = 'Arbeitsecke');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'office', 'Arbeitszimmer', '{"en": "Study", "ar": "غرفة مكتب", "tr": "Çalışma odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Schreibtisch',1,0),('Bürostuhl',1,1),('Monitor / Computer',1,2),('Drucker',1,3),('Bücherregal',1,4),('Rollcontainer',1,5),('Umzugskarton',6,6)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'office' AND "name" = 'Arbeitszimmer');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'office', 'Großes Arbeitszimmer', '{"en": "Large study", "ar": "غرفة مكتب كبيرة", "tr": "Büyük çalışma odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Schreibtisch',1,0),('Bürostuhl',1,1),('Monitor / Computer',2,2),('Drucker',1,3),('Aktenschrank',1,4),('Bücherregal',2,5),('Rollcontainer',1,6),('Schlafsofa',1,7),('Umzugskarton',10,8)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  2
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'office' AND "name" = 'Großes Arbeitszimmer');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'kitchen', 'Küche ohne Einbauküche', '{"en": "Kitchen without fitted units", "ar": "مطبخ بدون مطبخ مركّب", "tr": "Hazır mutfaksız mutfak"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Kühlschrank',1,0),('Herd',1,1),('Mikrowelle',1,2),('Küchenregal',1,3),('Umzugskarton',6,4)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'kitchen' AND "name" = 'Küche ohne Einbauküche');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'kitchen', 'Küche mit Einbauküche', '{"en": "Kitchen with fitted units", "ar": "مطبخ مع مطبخ مركّب", "tr": "Hazır mutfaklı mutfak"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Küchenzeile (komplett)',1,0),('Kühlschrank',1,1),('Geschirrspüler',1,2),('Mikrowelle',1,3),('Umzugskarton',8,4)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'kitchen' AND "name" = 'Küche mit Einbauküche');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'kitchen', 'Wohnküche mit Essplatz', '{"en": "Kitchen with dining area", "ar": "مطبخ مع طاولة طعام", "tr": "Yemek alanlı mutfak"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Küchenzeile (komplett)',1,0),('Kühlschrank',1,1),('Geschirrspüler',1,2),('Mikrowelle',1,3),('Esstisch',1,4),('Stuhl',4,5),('Umzugskarton',10,6)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  2
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'kitchen' AND "name" = 'Wohnküche mit Essplatz');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'dining', 'Essplatz für 2', '{"en": "Dining for two", "ar": "سفرة لشخصين", "tr": "İki kişilik yemek alanı"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Esstisch',1,0),('Stuhl',2,1),('Umzugskarton',2,2)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'dining' AND "name" = 'Essplatz für 2');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'dining', 'Esszimmer für 4', '{"en": "Dining room for four", "ar": "غرفة سفرة لـ 4 أشخاص", "tr": "Dört kişilik yemek odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Esstisch',1,0),('Stuhl',4,1),('Sideboard',1,2),('Umzugskarton',4,3)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'dining' AND "name" = 'Esszimmer für 4');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'dining', 'Esszimmer für 6', '{"en": "Dining room for six", "ar": "غرفة سفرة لـ 6 أشخاص", "tr": "Altı kişilik yemek odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Esstisch',1,0),('Stuhl',6,1),('Vitrine',1,2),('Sideboard',1,3),('Teppich',1,4),('Umzugskarton',6,5)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  2
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'dining' AND "name" = 'Esszimmer für 6');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'bathroom', 'Kleines Bad', '{"en": "Small bathroom", "ar": "حمّام صغير", "tr": "Küçük banyo"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Spiegelschrank',1,0),('Wäschekorb',1,1),('Umzugskarton',2,2)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'bathroom' AND "name" = 'Kleines Bad');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'bathroom', 'Bad mit Waschmaschine', '{"en": "Bathroom with washing machine", "ar": "حمّام مع غسالة", "tr": "Çamaşır makineli banyo"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Spiegelschrank',1,0),('Badschrank',1,1),('Waschmaschine',1,2),('Wäschekorb',1,3),('Umzugskarton',3,4)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'bathroom' AND "name" = 'Bad mit Waschmaschine');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'bathroom', 'Großes Bad', '{"en": "Large bathroom", "ar": "حمّام كبير", "tr": "Büyük banyo"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Spiegelschrank',1,0),('Badschrank',2,1),('Waschmaschine',1,2),('Wäschetrockner',1,3),('Wäschekorb',1,4),('Umzugskarton',4,5)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  2
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'bathroom' AND "name" = 'Großes Bad');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'wc', 'Gäste-WC', '{"en": "Guest toilet", "ar": "تواليت ضيوف", "tr": "Misafir tuvaleti"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Spiegelschrank',1,0),('Umzugskarton',1,1)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'wc' AND "name" = 'Gäste-WC');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'wc', 'WC mit Schrank', '{"en": "Toilet with cabinet", "ar": "تواليت مع خزانة", "tr": "Dolaplı tuvalet"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Spiegelschrank',1,0),('Badschrank',1,1),('Umzugskarton',1,2)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'wc' AND "name" = 'WC mit Schrank');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'hallway', 'Kleiner Flur', '{"en": "Small hallway", "ar": "ممر صغير", "tr": "Küçük koridor"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Garderobe',1,0),('Schuhregal',1,1),('Umzugskarton',1,2)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'hallway' AND "name" = 'Kleiner Flur');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'hallway', 'Flur', '{"en": "Hallway", "ar": "ممر", "tr": "Koridor"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Garderobe',1,0),('Schuhschrank',1,1),('Spiegel',1,2),('Kommode',1,3),('Umzugskarton',2,4)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'hallway' AND "name" = 'Flur');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'hallway', 'Flur für die Familie', '{"en": "Family hallway", "ar": "ممر لعائلة", "tr": "Aile koridoru"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Garderobe',1,0),('Schuhschrank',1,1),('Spiegel',1,2),('Kommode',1,3),('Kinderwagen',1,4),('Staubsauger',1,5),('Umzugskarton',3,6)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  2
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'hallway' AND "name" = 'Flur für die Familie');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'dressing', 'Kleine Ankleide', '{"en": "Small walk-in closet", "ar": "غرفة ملابس صغيرة", "tr": "Küçük giyinme odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Kleiderschrank (2-türig)',1,0),('Schuhregal',1,1),('Spiegel',1,2),('Umzugskarton',4,3)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'dressing' AND "name" = 'Kleine Ankleide');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'dressing', 'Ankleidezimmer', '{"en": "Walk-in closet", "ar": "غرفة ملابس", "tr": "Giyinme odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Kleiderschrank (4-türig)',1,0),('Kleiderschrank (2-türig)',1,1),('Kommode',1,2),('Schuhschrank',1,3),('Spiegel',1,4),('Koffer',2,5),('Umzugskarton',8,6)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'dressing' AND "name" = 'Ankleidezimmer');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'storage', 'Abstellkammer', '{"en": "Storage cupboard", "ar": "خزانة تخزين", "tr": "Kiler"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Kellerregal',1,0),('Staubsauger',1,1),('Bügelbrett',1,2),('Umzugskarton',4,3)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'storage' AND "name" = 'Abstellkammer');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'storage', 'Abstellraum', '{"en": "Storage room", "ar": "غرفة تخزين", "tr": "Depo odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Kellerregal',2,0),('Staubsauger',1,1),('Bügelbrett',1,2),('Wäscheständer',1,3),('Leiter',1,4),('Koffer',2,5),('Umzugskarton',8,6)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'storage' AND "name" = 'Abstellraum');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'utility', 'Hauswirtschaftsraum klein', '{"en": "Small utility room", "ar": "غرفة غسيل صغيرة", "tr": "Küçük çamaşır odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Waschmaschine',1,0),('Wäscheständer',1,1),('Bügelbrett',1,2),('Umzugskarton',2,3)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'utility' AND "name" = 'Hauswirtschaftsraum klein');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'utility', 'Hauswirtschaftsraum komplett', '{"en": "Full utility room", "ar": "غرفة غسيل كاملة", "tr": "Tam donanımlı çamaşır odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Waschmaschine',1,0),('Wäschetrockner',1,1),('Gefrierschrank',1,2),('Kellerregal',1,3),('Bügelbrett',1,4),('Wäscheständer',1,5),('Umzugskarton',4,6)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'utility' AND "name" = 'Hauswirtschaftsraum komplett');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'cellar', 'Kleines Kellerabteil', '{"en": "Small cellar compartment", "ar": "قسم قبو صغير", "tr": "Küçük bodrum bölmesi"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Kellerregal',1,0),('Fahrrad',1,1),('Umzugskarton',5,2)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'cellar' AND "name" = 'Kleines Kellerabteil');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'cellar', 'Keller', '{"en": "Cellar", "ar": "قبو", "tr": "Bodrum"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Kellerregal',2,0),('Fahrrad',2,1),('Werkzeugschrank',1,2),('Reifen (Satz)',1,3),('Truhe / Kiste',1,4),('Umzugskarton',10,5)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'cellar' AND "name" = 'Keller');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'cellar', 'Großer Keller', '{"en": "Large cellar", "ar": "قبو كبير", "tr": "Büyük bodrum"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Kellerregal',3,0),('Fahrrad',2,1),('Werkzeugschrank',1,2),('Reifen (Satz)',2,3),('Gefrierschrank',1,4),('Truhe / Kiste',2,5),('Umzugskarton',15,6)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  2
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'cellar' AND "name" = 'Großer Keller');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'attic', 'Kleiner Dachboden', '{"en": "Small attic", "ar": "علّية صغيرة", "tr": "Küçük çatı arası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Truhe / Kiste',1,0),('Koffer',2,1),('Umzugskarton',5,2)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'attic' AND "name" = 'Kleiner Dachboden');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'attic', 'Dachboden', '{"en": "Attic", "ar": "علّية", "tr": "Çatı arası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Kellerregal',2,0),('Truhe / Kiste',2,1),('Koffer',2,2),('Matratze',1,3),('Umzugskarton',10,4)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'attic' AND "name" = 'Dachboden');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'hobby', 'Fitnessecke', '{"en": "Fitness corner", "ar": "زاوية رياضة", "tr": "Spor köşesi"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Heimtrainer',1,0),('Hantelbank',1,1),('Umzugskarton',2,2)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'hobby' AND "name" = 'Fitnessecke');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'hobby', 'Hobbyraum', '{"en": "Hobby room", "ar": "غرفة هوايات", "tr": "Hobi odası"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Laufband',1,0),('Heimtrainer',1,1),('Hantelbank',1,2),('Bücherregal',1,3),('Sessel',1,4),('Umzugskarton',4,5)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'hobby' AND "name" = 'Hobbyraum');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'balcony', 'Kleiner Balkon', '{"en": "Small balcony", "ar": "بلكون صغير", "tr": "Küçük balkon"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Gartentisch',1,0),('Gartenstuhl',2,1),('Pflanzkübel',2,2)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'balcony' AND "name" = 'Kleiner Balkon');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'balcony', 'Balkon', '{"en": "Balcony", "ar": "بلكون", "tr": "Balkon"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Gartentisch',1,0),('Gartenstuhl',4,1),('Pflanzkübel',4,2),('Sonnenschirm',1,3),('Wäscheständer',1,4)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'balcony' AND "name" = 'Balkon');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'balcony', 'Terrasse', '{"en": "Terrace", "ar": "تراس", "tr": "Teras"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Gartentisch',1,0),('Gartenstuhl',6,1),('Gartenbank',1,2),('Sonnenliege',2,3),('Sonnenschirm',1,4),('Grill',1,5),('Pflanzkübel',6,6)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  2
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'balcony' AND "name" = 'Terrasse');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'garden', 'Kleiner Garten', '{"en": "Small garden", "ar": "حديقة صغيرة", "tr": "Küçük bahçe"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Gartentisch',1,0),('Gartenstuhl',4,1),('Rasenmäher',1,2)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'garden' AND "name" = 'Kleiner Garten');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'garden', 'Garten', '{"en": "Garden", "ar": "حديقة", "tr": "Bahçe"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Gartentisch',1,0),('Gartenstuhl',6,1),('Gartenbank',1,2),('Sonnenliege',2,3),('Sonnenschirm',1,4),('Grill',1,5),('Rasenmäher',1,6),('Pflanzkübel',4,7)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'garden' AND "name" = 'Garten');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'garage', 'Garage', '{"en": "Garage", "ar": "كراج", "tr": "Garaj"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Fahrrad',2,0),('Reifen (Satz)',1,1),('Kellerregal',1,2),('Umzugskarton',4,3)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  0
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'garage' AND "name" = 'Garage');
--> statement-breakpoint
INSERT INTO "catalog_sets" ("room", "name", "name_i18n", "items", "sort_order")
SELECT 'garage', 'Garage mit Werkstatt', '{"en": "Garage with workshop", "ar": "كراج مع ورشة", "tr": "Atölyeli garaj"}'::jsonb,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('catalogId', ci."id", 'count', p.cnt) ORDER BY p.ord)
    FROM (VALUES ('Fahrrad',2,0),('Reifen (Satz)',2,1),('Werkzeugschrank',1,2),('Kellerregal',2,3),('Rasenmäher',1,4),('Leiter',1,5),('Umzugskarton',8,6)) AS p(nm, cnt, ord)
    JOIN LATERAL (SELECT "id" FROM "catalog_items" WHERE "kind" = 'furniture' AND "name" = p.nm ORDER BY "is_active" DESC LIMIT 1) ci ON true), '[]'::jsonb),
  1
WHERE NOT EXISTS (SELECT 1 FROM "catalog_sets" WHERE "room" = 'garage' AND "name" = 'Garage mit Werkstatt');