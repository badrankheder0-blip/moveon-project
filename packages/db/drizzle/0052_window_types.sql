-- More kinds of window for the cleaning: the planner counts thirteen, from the
-- small bathroom window to shop windows and conservatories. Each gets its own
-- rate (VAT included); 0 means the team prices it on request. Rates an office
-- already set are kept.
INSERT INTO "price_settings" ("key", "label", "value", "unit") VALUES
  ('win_small', 'Small window (bathroom, WC, cellar)', '8.00', 'EUR'),
  ('win_single', 'Window, one casement', '10.00', 'EUR'),
  ('win_triple', 'Window, three casements / wide', '15.00', 'EUR'),
  ('win_muntin', 'Window with glazing bars', '16.00', 'EUR'),
  ('win_floor', 'Floor-length window / French balcony', '13.00', 'EUR'),
  ('win_glass_door', 'Door with glass', '9.00', 'EUR'),
  ('win_special', 'Special shape (round, arched, triangular)', '0.00', 'EUR'),
  ('win_shop', 'Shop window', '0.00', 'EUR'),
  ('win_conservatory', 'Conservatory / glass roof', '0.00', 'EUR')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
UPDATE "price_settings" SET "label" = 'Window, two casements' WHERE "key" = 'win_standard' AND "label" = 'Standard window';
--> statement-breakpoint
UPDATE "price_settings" SET "label" = 'Glass front / lift-and-slide door' WHERE "key" = 'win_large' AND "label" = 'Large / floor-to-ceiling glass';
