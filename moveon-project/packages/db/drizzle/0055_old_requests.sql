-- Repairs two kinds of rows written before the fixes of December 2026.
--
-- 1. A business visit request kept only its first service in "booking"
--    ({"services": {"moving": true}}) although the customer picked several.
--    The request's own text still lists them ("– Leistungen: Umzug, Reinigung"),
--    so they are read back from there and merged in. Nothing is removed.
WITH "listed" AS (
  SELECT "id", (regexp_match("needs", 'Leistungen:\s*([^·\n]+)'))[1] AS "names"
  FROM "sales_quotes"
  WHERE "source" = 'website' AND "needs" ~ 'Leistungen:'
), "keys" AS (
  SELECT "id", jsonb_object_agg("key", true) AS "services"
  FROM (
    SELECT "listed"."id",
      CASE lower(trim("name"))
        WHEN 'umzug' THEN 'moving'
        WHEN 'renovierung' THEN 'renovation'
        WHEN 'reinigung' THEN 'cleaning'
        WHEN 'entrümpelung' THEN 'disposal'
      END AS "key"
    FROM "listed", unnest(string_to_array("listed"."names", ',')) AS "name"
  ) AS "each"
  WHERE "key" IS NOT NULL
  GROUP BY "id"
)
UPDATE "sales_quotes" AS "q"
SET "booking" = jsonb_set(coalesce("q"."booking", '{}'::jsonb), '{services}', coalesce("q"."booking"->'services', '{}'::jsonb) || "keys"."services"),
    "updated_at" = now()
FROM "keys"
WHERE "keys"."id" = "q"."id"
  AND NOT (coalesce("q"."booking"->'services', '{}'::jsonb) @> "keys"."services");--> statement-breakpoint

-- 2. An accepted business offer was booked onto the day of the site visit,
--    which is not the day of the work. An office may also have chosen that day
--    on purpose, and the two cannot be told apart, so no date is changed: the
--    order gets a note asking the office to check it with the customer.
UPDATE "orders" AS "o"
SET "internal_notes" = concat_ws(E'\n', nullif("o"."internal_notes", ''), 'Bitte prüfen (Datenkorrektur): Der Termin liegt auf dem Besichtigungstag ' || to_char("o"."scheduled_date", 'DD.MM.YYYY') || '. Falls das nicht der Ausführungstag ist, bitte den Termin mit dem Kunden abstimmen.'),
    "updated_at" = now()
FROM "sales_quotes" AS "q"
WHERE "q"."order_id" = "o"."id"
  AND "q"."customer_type" = 'business'
  AND "q"."visit_date" IS NOT NULL
  AND "o"."scheduled_date" = "q"."visit_date"
  AND "o"."scheduled_date" >= CURRENT_DATE
  AND "o"."status" = 'confirmed'
  AND NOT EXISTS (
    SELECT 1 FROM "audit_logs" AS "a"
    WHERE "a"."entity_id" = "o"."id"::text AND "a"."changes" LIKE '%"scheduledDate"%' AND "a"."action" <> 'order.created'
  );
