-- German homes have more rooms than the planner listed: guest room, guest
-- toilet, walk-in closet, storage room, utility room, attic, hobby room and
-- garden. Their usual pieces are added, and the pieces already there are
-- offered in them too. Nothing the office named itself is touched.
INSERT INTO "catalog_items" ("kind", "category", "name", "volume_m3", "rooms", "sort_order") VALUES
  ('furniture', 'Wohnzimmer', 'Schlafsofa', 1.50, '["guest", "living", "office", "hobby"]'::jsonb, 200),
  ('furniture', 'Flur', 'Schuhregal', 0.30, '["hallway", "dressing"]'::jsonb, 201),
  ('furniture', 'Flur', 'Kinderwagen', 0.40, '["hallway", "kids"]'::jsonb, 202),
  ('furniture', 'Hauswirtschaft', 'Staubsauger', 0.10, '["storage", "utility", "hallway"]'::jsonb, 203),
  ('furniture', 'Hauswirtschaft', 'Bügelbrett', 0.10, '["storage", "utility"]'::jsonb, 204),
  ('furniture', 'Hauswirtschaft', 'Wäscheständer', 0.10, '["utility", "storage", "bathroom", "balcony"]'::jsonb, 205),
  ('furniture', 'Hauswirtschaft', 'Leiter', 0.20, '["storage", "utility", "cellar", "garage"]'::jsonb, 206),
  ('furniture', 'Keller & Garage', 'Koffer', 0.15, '["storage", "attic", "cellar", "dressing", "bedroom"]'::jsonb, 207),
  ('furniture', 'Keller & Garage', 'Truhe / Kiste', 0.40, '["attic", "cellar", "storage"]'::jsonb, 208),
  ('furniture', 'Hobby & Sport', 'Laufband', 1.20, '["hobby"]'::jsonb, 209),
  ('furniture', 'Hobby & Sport', 'Heimtrainer', 0.60, '["hobby"]'::jsonb, 210),
  ('furniture', 'Hobby & Sport', 'Hantelbank', 0.60, '["hobby", "cellar"]'::jsonb, 211),
  ('furniture', 'Hobby & Sport', 'Tischtennisplatte', 1.50, '["hobby", "garage", "cellar", "garden"]'::jsonb, 212),
  ('furniture', 'Balkon & Garten', 'Gartenbank', 0.60, '["garden", "balcony"]'::jsonb, 213),
  ('furniture', 'Balkon & Garten', 'Sonnenliege', 0.40, '["garden", "balcony"]'::jsonb, 214)
ON CONFLICT ("kind", "category", "name") DO NOTHING;
--> statement-breakpoint
UPDATE "catalog_items" AS item SET "rooms" = (
  SELECT coalesce(jsonb_agg(DISTINCT room), '[]'::jsonb) FROM jsonb_array_elements_text(item.rooms || extra.rooms) AS room
) FROM (VALUES
  ('Bett (Einzel)', '["guest"]'::jsonb),
  ('Bett (Doppel)', '["guest"]'::jsonb),
  ('Matratze', '["guest", "attic"]'::jsonb),
  ('Kleiderschrank (2-türig)', '["guest", "dressing"]'::jsonb),
  ('Kleiderschrank (4-türig)', '["dressing"]'::jsonb),
  ('Kommode', '["guest", "dressing"]'::jsonb),
  ('Nachttisch', '["guest"]'::jsonb),
  ('Spiegel', '["guest", "dressing", "wc"]'::jsonb),
  ('Stehlampe', '["guest", "hobby"]'::jsonb),
  ('Teppich', '["guest", "hobby"]'::jsonb),
  ('Sessel', '["guest", "hobby"]'::jsonb),
  ('Schreibtisch', '["guest"]'::jsonb),
  ('Bücherregal', '["guest", "hobby", "attic"]'::jsonb),
  ('Fernseher', '["guest", "hobby"]'::jsonb),
  ('Waschbecken / Sanitär', '["wc"]'::jsonb),
  ('Spiegelschrank', '["wc"]'::jsonb),
  ('Badschrank', '["wc"]'::jsonb),
  ('Waschmaschine', '["utility"]'::jsonb),
  ('Wäschetrockner', '["utility"]'::jsonb),
  ('Gefrierschrank', '["utility", "storage", "garage"]'::jsonb),
  ('Wäschekorb', '["utility"]'::jsonb),
  ('Kellerregal', '["storage", "utility", "attic"]'::jsonb),
  ('Werkzeugschrank', '["utility"]'::jsonb),
  ('Fahrrad', '["garden"]'::jsonb),
  ('Grill', '["garden"]'::jsonb),
  ('Gartentisch', '["garden"]'::jsonb),
  ('Gartenstuhl', '["garden"]'::jsonb),
  ('Pflanzkübel', '["garden"]'::jsonb),
  ('Sonnenschirm', '["garden"]'::jsonb),
  ('Rasenmäher', '["garden"]'::jsonb),
  ('Zimmerpflanze', '["guest"]'::jsonb),
  ('Schuhschrank', '["dressing"]'::jsonb),
  ('Umzugskarton', '["guest", "wc", "dressing", "storage", "utility", "attic", "hobby", "garden"]'::jsonb)
) AS extra(name, rooms)
WHERE item.kind = 'furniture' AND item.name = extra.name AND item.rooms <> '[]'::jsonb;
