// Fails when code inside `db.transaction(async (tx) => …)` reads through the
// global `db` pool, directly or through a helper it calls.
//
// Why it matters: the transaction already holds one pooled connection. A
// query through `db` waits for a second one. When as many requests as the
// pool has connections do that at once, each holds one and waits for another,
// and the whole API stops answering until it is restarted. That happened to
// bookings in December 2026 (getRules() inside assertDaysOpen). Helpers that
// may run inside a transaction take an `executor` (`Executor` from @mon/db)
// and are handed `tx`.
//
// A static check, run with `pnpm check-types`: it follows calls to functions
// declared in src/ by name, through every helper the transaction is handed
// to (a parameter named tx / executor / db) and every helper that is not.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("../src/", import.meta.url).pathname;

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : path.endsWith(".ts") ? [path] : [];
  });
}

/** The text of the block that starts right after `open` (an index just past "{"). */
function blockAt(source, open) {
  let depth = 1;
  let i = open;
  while (depth > 0 && i < source.length) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") depth -= 1;
    i += 1;
  }
  return source.slice(open, i);
}

const files = new Map(walk(root).map((path) => [path, readFileSync(path, "utf8")]));

const functions = new Map();
for (const [path, source] of files) {
  for (const match of source.matchAll(/(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*(?:<[^>]*>)?\(([^)]*)\)[^{]*\{/g)) {
    const list = functions.get(match[1]) ?? [];
    list.push({ path, params: match[2], body: blockAt(source, match.index + match[0].length) });
    functions.set(match[1], list);
  }
}

const GLOBAL_DB = /(?<![\w.])db\s*\.(?!transaction\b)/;

/** The executor parameter of a function (tx, executor, db), if it takes one. */
function executorParam(params) {
  return params.match(/\b(tx|executor|db)\s*[?:=]/)?.[1] ?? null;
}

/**
 * Where code that holds a transaction (named `txName` in `body`) reaches the
 * global pool: a direct `db.` call, or a call that either leaves the
 * transaction behind and reads through `db` somewhere down the line, or hands
 * it on to a helper that itself does one of those.
 */
function leaks(body, txName, seen = new Set()) {
  if (GLOBAL_DB.test(body)) return ["the global db"];
  for (const call of body.matchAll(/(\w+)\(([^()]*)\)/g)) {
    const name = call[1];
    if (!functions.has(name) || seen.has(name)) continue;
    seen.add(name);
    const passesTx = new RegExp(`\\b${txName}\\b`).test(call[2]);
    for (const fn of functions.get(name)) {
      const param = executorParam(fn.params);
      const chain = passesTx && param ? leaks(fn.body, param, seen) : param ? null : leaks(fn.body, "\u0000", seen);
      if (chain) return [`${name} (${relative(root, fn.path)})`, ...chain];
    }
  }
  return null;
}

const problems = [];
for (const [path, source] of files) {
  for (const match of source.matchAll(/\.transaction\(\s*async\s*\(?\s*(\w+)\s*\)?\s*=>\s*\{/g)) {
    const body = blockAt(source, match.index + match[0].length);
    const line = source.slice(0, match.index).split("\n").length;
    const chain = leaks(body, match[1]);
    if (chain) problems.push(`${relative(root, path)}:${line}: ${chain.join(" → ")}`);
  }
}

if (problems.length) {
  console.error("Global db pool used inside a transaction (pass `tx` instead):\n" + [...new Set(problems)].map((p) => `  ${p}`).join("\n"));
  process.exit(1);
}
console.log("check-pool-in-transaction: no global db use inside transactions");
