// From apps/api: TSX_TSCONFIG_PATH=../web/tsconfig.json node --import tsx ../web/scripts/test-admin-forms.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { QueryClient } from "@tanstack/react-query";
import { fleetQuery } from "../lib/admin/fleet-query";
import { countIn, MAX_CUSTOM_CATEGORIES } from "../app/[locale]/admin/faq/slots";
import { discountAmount } from "../app/[locale]/admin/rabatte/value";
import { readItems } from "../app/components/mon/links";

test("discount amounts accept decimal commas and one matching unit", () => {
  for (const input of ["25.50", "€ 25,50", " 25,50 € "]) assert.equal(discountAmount(input, "fixed"), "25.50");
  assert.equal(discountAmount("12,5 %", "percentage"), "12.5");
  for (const input of ["-10", "1e2", "5x5", "0", "10.123", "€25€", "€€25", "25%"]) {
    assert.equal(discountAmount(input, "fixed"), null, input);
  }
  for (const input of ["-10", "1e2", "10%%", "25€"]) assert.equal(discountAmount(input, "percentage"), null, input);
});

test("FAQ counts consecutive questions across translations up to the public limit", () => {
  const value = (_section: string, slot: string, locale: string) => {
    const n = Number(slot.split(".")[2]);
    return locale === (n % 2 ? "ar" : "de") ? "Question" : "";
  };
  assert.equal(countIn({ value }, "page-faq", "extra.test", ["q", "a"]), 60);
  const gap = (_section: string, slot: string) => slot.includes(".26.") ? " " : "Question";
  assert.equal(countIn({ value: gap }, "page-faq", "extra.test", ["q", "a"]), 25);
});

test("the category creation limit matches the public FAQ reader", () => {
  const copy = Object.fromEntries(Array.from({ length: 61 }, (_, i) => ["custom." + (i + 1) + ".id", "item"]));
  assert.equal(MAX_CUSTOM_CATEGORIES, readItems(copy, "custom", ["id", "icon"]).length);
});

test("visiting quotes first leaves a team list for settings and keeps vehicles separate", async () => {
  const cache = new QueryClient();
  const team = { id: "a", name: "North", isActive: true, area: "A" };
  const http = {
    async get<T>(path: string) {
      assert.equal(path, "/api/fleet/teams");
      return { teams: [team] } as T;
    },
  };
  try {
    const quotes = fleetQuery<{ name: string }>(http, "teams");
    await cache.fetchQuery(quotes);
    const settings = fleetQuery<typeof team>(http, "teams");
    assert.deepEqual(cache.getQueryData(settings.queryKey), [team]);
    assert.equal(cache.getQueryData(fleetQuery(http, "vehicles").queryKey), undefined);
  } finally {
    cache.clear();
  }
});
