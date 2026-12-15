ALTER TABLE "catalog_items" ADD COLUMN "rooms" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
-- The standard furniture of each room, so the planner can offer a bedroom
-- with its bed, wardrobe and bedside tables ready to pick. Items the office
-- already has (same category and name) are left as they are.
INSERT INTO "catalog_items" ("kind", "category", "name", "volume_m3", "rooms", "sort_order") VALUES
  ('furniture', 'Wohnzimmer', 'Ecksofa', 2.50, '["living"]'::jsonb, 100),
  ('furniture', 'Wohnzimmer', 'Wohnwand', 3.00, '["living"]'::jsonb, 101),
  ('furniture', 'Wohnzimmer', 'Vitrine', 1.00, '["living", "dining"]'::jsonb, 102),
  ('furniture', 'Wohnzimmer', 'Sideboard', 1.00, '["living", "dining"]'::jsonb, 103),
  ('furniture', 'Wohnzimmer', 'Fernseher', 0.20, '["living", "bedroom", "kids"]'::jsonb, 104),
  ('furniture', 'Wohnzimmer', 'Beistelltisch', 0.20, '["living", "bedroom"]'::jsonb, 105),
  ('furniture', 'Wohnzimmer', 'Stehlampe', 0.20, '["living", "bedroom", "office"]'::jsonb, 106),
  ('furniture', 'Wohnzimmer', 'Teppich', 0.20, '["living", "bedroom", "kids", "office", "dining"]'::jsonb, 107),
  ('furniture', 'Wohnzimmer', 'Zimmerpflanze', 0.20, '["living", "office", "balcony"]'::jsonb, 108),
  ('furniture', 'Schlafzimmer', 'Nachttisch', 0.20, '["bedroom"]'::jsonb, 109),
  ('furniture', 'Schlafzimmer', 'Spiegel', 0.10, '["bedroom", "hallway", "bathroom"]'::jsonb, 110),
  ('furniture', 'Schlafzimmer', 'Schminktisch', 0.50, '["bedroom"]'::jsonb, 111),
  ('furniture', 'Kinderzimmer', 'Kinderbett', 0.80, '["kids"]'::jsonb, 112),
  ('furniture', 'Kinderzimmer', 'Hochbett', 1.50, '["kids"]'::jsonb, 113),
  ('furniture', 'Kinderzimmer', 'Wickelkommode', 0.60, '["kids"]'::jsonb, 114),
  ('furniture', 'Kinderzimmer', 'Spielzeugkiste', 0.20, '["kids"]'::jsonb, 115),
  ('furniture', 'Kinderzimmer', 'Kinderregal', 0.40, '["kids"]'::jsonb, 116),
  ('furniture', 'Küche', 'Herd', 0.40, '["kitchen"]'::jsonb, 117),
  ('furniture', 'Küche', 'Gefrierschrank', 0.80, '["kitchen", "cellar"]'::jsonb, 118),
  ('furniture', 'Küche', 'Mikrowelle', 0.10, '["kitchen"]'::jsonb, 119),
  ('furniture', 'Küche', 'Küchenregal', 0.50, '["kitchen"]'::jsonb, 120),
  ('furniture', 'Küche', 'Eckbank', 1.00, '["kitchen", "dining"]'::jsonb, 121),
  ('furniture', 'Büro', 'Rollcontainer', 0.20, '["office"]'::jsonb, 122),
  ('furniture', 'Büro', 'Monitor / Computer', 0.20, '["office", "kids"]'::jsonb, 123),
  ('furniture', 'Büro', 'Drucker', 0.10, '["office"]'::jsonb, 124),
  ('furniture', 'Bad', 'Wäschetrockner', 0.60, '["bathroom", "cellar"]'::jsonb, 125),
  ('furniture', 'Bad', 'Badschrank', 0.40, '["bathroom"]'::jsonb, 126),
  ('furniture', 'Bad', 'Spiegelschrank', 0.20, '["bathroom"]'::jsonb, 127),
  ('furniture', 'Bad', 'Wäschekorb', 0.10, '["bathroom", "bedroom"]'::jsonb, 128),
  ('furniture', 'Flur', 'Garderobe', 0.80, '["hallway"]'::jsonb, 129),
  ('furniture', 'Flur', 'Schuhschrank', 0.50, '["hallway"]'::jsonb, 130),
  ('furniture', 'Balkon & Garten', 'Gartentisch', 0.50, '["balcony"]'::jsonb, 131),
  ('furniture', 'Balkon & Garten', 'Gartenstuhl', 0.20, '["balcony"]'::jsonb, 132),
  ('furniture', 'Balkon & Garten', 'Pflanzkübel', 0.20, '["balcony"]'::jsonb, 133),
  ('furniture', 'Balkon & Garten', 'Sonnenschirm', 0.20, '["balcony"]'::jsonb, 134),
  ('furniture', 'Balkon & Garten', 'Grill', 0.40, '["balcony", "garage"]'::jsonb, 135),
  ('furniture', 'Keller & Garage', 'Kellerregal', 0.60, '["cellar", "garage"]'::jsonb, 136),
  ('furniture', 'Keller & Garage', 'Werkzeugschrank', 0.80, '["garage", "cellar"]'::jsonb, 137),
  ('furniture', 'Keller & Garage', 'Reifen (Satz)', 0.40, '["garage", "cellar"]'::jsonb, 138),
  ('furniture', 'Keller & Garage', 'Rasenmäher', 0.50, '["garage", "cellar"]'::jsonb, 139)
ON CONFLICT ("kind", "category", "name") DO NOTHING;
--> statement-breakpoint
-- Which rooms the items the planner already had belong in; only where the
-- office has not chosen rooms itself.
UPDATE "catalog_items" AS item SET "rooms" = typical.rooms FROM (VALUES
  ('Sofa (2-Sitzer)', '["living"]'::jsonb),
  ('Sofa (3-Sitzer)', '["living"]'::jsonb),
  ('Sessel', '["living", "bedroom"]'::jsonb),
  ('Couchtisch', '["living"]'::jsonb),
  ('TV-Schrank', '["living"]'::jsonb),
  ('Bücherregal', '["living", "office", "kids"]'::jsonb),
  ('Bett (Einzel)', '["bedroom", "kids"]'::jsonb),
  ('Bett (Doppel)', '["bedroom"]'::jsonb),
  ('Matratze', '["bedroom", "kids"]'::jsonb),
  ('Kleiderschrank (2-türig)', '["bedroom", "kids"]'::jsonb),
  ('Kleiderschrank (4-türig)', '["bedroom"]'::jsonb),
  ('Kommode', '["bedroom", "kids", "hallway"]'::jsonb),
  ('Küchenzeile (komplett)', '["kitchen"]'::jsonb),
  ('Kühlschrank', '["kitchen"]'::jsonb),
  ('Geschirrspüler', '["kitchen"]'::jsonb),
  ('Waschmaschine', '["kitchen", "bathroom", "cellar"]'::jsonb),
  ('Esstisch', '["kitchen", "dining"]'::jsonb),
  ('Stuhl', '["kitchen", "dining", "office"]'::jsonb),
  ('Schreibtisch', '["office", "kids"]'::jsonb),
  ('Bürostuhl', '["office", "kids"]'::jsonb),
  ('Aktenschrank', '["office"]'::jsonb),
  ('Umzugskarton', '["living", "bedroom", "kitchen", "dining", "office", "kids", "bathroom", "hallway", "balcony", "cellar", "garage", "other"]'::jsonb),
  ('Fahrrad', '["cellar", "garage", "balcony", "hallway"]'::jsonb),
  ('Waschbecken / Sanitär', '["bathroom"]'::jsonb)
) AS typical(name, rooms)
WHERE item.kind = 'furniture' AND item.name = typical.name AND item.rooms = '[]'::jsonb;
