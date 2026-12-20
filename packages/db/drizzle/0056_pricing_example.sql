-- The pricing page's worked example is priced live now (GET /api/pricing/example).
-- Its price lines and total used to be fixed texts that had drifted from the
-- rate card (274 € shown for a move the planner charged 732,86 € for). The
-- rows are removed so the content editor no longer offers figures the page
-- does not show. The example's labels, inputs and button stay editable.
DELETE FROM "content_blocks"
WHERE "section" = 'page-pricing'
  AND ("slot" LIKE 'estimate.lines.%' OR "slot" = 'estimate.total.value');
