#!/usr/bin/env node
/**
 * Runs every dashboard QA script in turn and reports the total.
 *
 *   node apps/api/qa/run-all.mjs
 *
 * Each script also runs alone: node apps/api/qa/discounts.mjs
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

/**
 * Sign-in is limited to 10 attempts per 15 minutes per address. Each script
 * stays under it; all of them in a row do not. Between scripts the counters
 * are cleared in the development Redis (REDIS_URL, else the repository .env).
 * Never point this at production.
 */
async function clearSignInLimits() {
  let url = process.env.REDIS_URL;
  if (!url) {
    try {
      url = readFileSync(new URL("../../../.env", import.meta.url), "utf8").match(/^REDIS_URL=(.+)$/m)?.[1]?.trim();
    } catch {
      return;
    }
  }
  if (!url) return;
  const { default: Redis } = await import("ioredis");
  const redis = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 1 });
  try {
    await redis.connect();
    const keys = await redis.keys("ratelimit:*");
    if (keys.length) await redis.del(...keys);
  } catch {
    // No Redis to reach: the scripts run anyway and may meet the limit.
  } finally {
    redis.disconnect();
  }
}

const scripts = [
  "roles-and-rules.mjs",
  "discounts.mjs",
  "catalogue-and-content.mjs",
  "orders-and-inbox.mjs",
  "payment-details.mjs",
  "cancellation.mjs",
  "undated-orders.mjs",
  "outstanding.mjs",
  "invoice-prefill.mjs",
  "invoice-address.mjs",
  "quote-online.mjs",
  "job-day-and-photos.mjs",
  "guest-to-account.mjs",
  "withdrawal.mjs",
  "cancellation-invoice.mjs",
  "dunning.mjs",
  "privacy.mjs",
  "e-invoice.mjs",
  "online-payment.mjs",
  "booking-bundle.mjs",
  "request-cancel.mjs",
  "request-address.mjs",
  "documents-and-exports.mjs",
  "catalog-rooms.mjs",
  "catalog-sets.mjs",
  "two-day-jobs.mjs",
  "plan-pdf.mjs",
  "sync-terms.mjs",
  "flow-office.mjs",
];
let passed = 0;
let total = 0;
for (const script of scripts) {
  await clearSignInLimits();
  console.log(`\n═══ ${script}`);
  const run = spawnSync(process.execPath, [new URL(script, import.meta.url).pathname], { encoding: "utf8" });
  process.stdout.write(run.stdout);
  if (run.stderr) process.stderr.write(run.stderr);
  passed += (run.stdout.match(/^\s+✓/gm) ?? []).length;
  total += (run.stdout.match(/^\s+[✓✗]/gm) ?? []).length;
  // A script that crashed before reporting a failure still counts as one.
  if (run.status !== 0 && !/^\s+✗/m.test(run.stdout)) {
    total += 1;
    console.log(`  ✗ ${script} stopped with exit code ${run.status}`);
  }
}
console.log(`\n${"═".repeat(58)}\n  ${passed}/${total} passed`);
process.exit(passed === total ? 0 : 1);
