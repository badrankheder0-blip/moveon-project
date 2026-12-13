-- Clearance at an all-inclusive price per piece (carrying, transport and
-- disposal fees), by the kinds the booking planner asks for, and a minimum
-- order. Before, every clearance went to the office for a price.
-- Rates an office already set under the same key are kept.
INSERT INTO "price_settings" ("key", "label", "value", "unit") VALUES
  ('disp_large_furniture', 'Clearance: large furniture', '45.00', 'EUR'),
  ('disp_small_furniture', 'Clearance: small furniture', '20.00', 'EUR'),
  ('disp_large_electronics', 'Clearance: large appliances & electronics', '40.00', 'EUR'),
  ('disp_small_electronics', 'Clearance: small electronics', '10.00', 'EUR'),
  ('disp_min', 'Minimum clearance order', '99.00', 'EUR')
ON CONFLICT ("key") DO NOTHING;
