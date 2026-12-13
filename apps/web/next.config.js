/** @type {import('next').NextConfig} */

const { createHash } = require("node:crypto");
const { existsSync, readFileSync } = require("node:fs");
const { resolve } = require("node:path");

/**
 * Values `middleware.ts` needs, taken from the monorepo's root .env.
 *
 * Next only reads .env files inside this app, but the repo deliberately keeps
 * one .env at the root so every app agrees on the same secrets. Without this
 * bridge the middleware verifies the session hint against an empty secret,
 * `readHint` returns null for everyone, and a signed-in administrator is
 * redirected to /login — a failure that looks like a broken session rather
 * than missing configuration.
 *
 * ## What this process is given, and what it is not
 *
 * It is given the key that verifies a *session hint*, and never the key that
 * mints API access tokens. Those used to be the same value, which meant any
 * secret disclosure from the web tier escalated straight to forging sessions
 * against the API — a steep price for a routing convenience. When
 * `JWT_HINT_SECRET` is not configured the hint key is derived from the access
 * secret by a one-way hash, here and identically in `packages/auth/src/tokens.ts`
 * (`deriveHintSecret`); the access secret itself is read, used for that
 * derivation, and deliberately not written into this process's environment.
 *
 * Neither value may ever gain a NEXT_PUBLIC_ prefix: that inlines it into the
 * browser bundle, which for a signing key means publishing it. They are read
 * here instead, where they reach the Node process only. Middleware runs in the
 * edge sandbox, which is handed a copy of this process's environment at request
 * time, so setting them here works under both `next dev` and `next start`.
 */
const FROM_ROOT_ENV = [
  "JWT_ACCESS_SECRET",
  "JWT_HINT_SECRET",
  "JWT_ISSUER",
  /**
   * The API origin the browser calls.
   *
   * Next only reads `.env` files inside this app, and this repo keeps one at the
   * root — so on a server this was simply absent at build time and every page
   * shipped the `http://localhost:4000` fallback baked into the bundle. The
   * symptom is a site that renders perfectly and cannot sign anyone in: the
   * visitor's own browser is asked to call port 4000 on the visitor's own
   * machine. A deploy cannot be trusted to remember to export it, so it is read
   * from the same file as everything else.
   */
  "NEXT_PUBLIC_API_URL",
  /**
   * The browser key for Google Maps on the booking planner. Public by design —
   * a Maps JavaScript API key is restricted by referrer, not kept secret — and
   * inlined at build time like the API origin above.
   */
  "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY",
];

/** Mirrors `deriveHintSecret` in packages/auth — one rule, written twice. */
function deriveHintSecret(source) {
  return createHash("sha256").update(`mon:session-hint:v1:${source}`).digest("base64");
}

function readRootEnv() {
  const file = resolve(__dirname, "../../.env");
  const values = {};

  if (!existsSync(file)) return values;

  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;

    const [, key, rawValue] = match;
    if (!FROM_ROOT_ENV.includes(key)) continue;

    // Strip one layer of matching quotes, the way dotenv does.
    values[key] = rawValue.trim().replace(/^(['"])([\s\S]*)\1$/, "$2");
  }

  return values;
}

function loadRootEnv() {
  // A Windows line ending on an injected value (docker --env-file or a shell's
  // `source` keep it) would be baked into the browser bundle: every API call
  // would go to "http://…:4000\r" and fail.
  for (const key of FROM_ROOT_ENV) {
    if (process.env[key]) process.env[key] = process.env[key].replace(/\r+$/, "");
  }

  const fromFile = readRootEnv();

  // An already-set variable always wins, so a container or CI that injects the
  // real value is never overwritten by whatever the file holds. Assigning an
  // absent value is not the same as leaving it alone — process.env coerces,
  // and the middleware would then verify against the issuer "undefined" and
  // redirect every signed-in user to /login.
  if (!process.env.JWT_ISSUER && fromFile.JWT_ISSUER) {
    process.env.JWT_ISSUER = fromFile.JWT_ISSUER;
  }

  // Same rule: an injected value wins, the file fills the gap. This one is
  // inlined into the client bundle at build time, so it has to be set before
  // Next starts compiling — which is exactly when this file runs.
  if (!process.env.NEXT_PUBLIC_API_URL && fromFile.NEXT_PUBLIC_API_URL) {
    process.env.NEXT_PUBLIC_API_URL = fromFile.NEXT_PUBLIC_API_URL;
  }

  if (!process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY && fromFile.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY) {
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = fromFile.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  }

  if (process.env.JWT_HINT_SECRET) return;

  if (fromFile.JWT_HINT_SECRET) {
    process.env.JWT_HINT_SECRET = fromFile.JWT_HINT_SECRET;
    return;
  }

  // No separate hint secret configured. Derive one rather than fall back to
  // the access secret: the derivation is what keeps this process unable to
  // sign an access token even though it can verify a hint.
  const accessSecret = process.env.JWT_ACCESS_SECRET || fromFile.JWT_ACCESS_SECRET;

  if (accessSecret) {
    process.env.JWT_HINT_SECRET = deriveHintSecret(accessSecret);
  }
}

loadRootEnv();

/**
 * Builds and the dev server use separate output directories.
 *
 * `next build` writes into `.next` by default, which is the same directory the
 * running dev server serves from — so a build taken while `next dev` is up
 * leaves the dev server returning 500s until it is restarted. Giving builds
 * their own directory lets both run at once.
 */
const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",

  /**
   * Pages taken off the site, sent on permanently (301) so old links and
   * search results still land somewhere useful.
   *
   * The moving plan (/so-funktioniert, "Umzugsplan") was removed; its visitors
   * go to the services page. Both with and without a language prefix — the
   * middleware adds the prefix to a bare path, and this answers either form.
   */
  async redirects() {
    return [
      { source: "/:locale(de|en|ar|tr)/so-funktioniert", destination: "/:locale/leistungen", statusCode: 301 },
      { source: "/so-funktioniert", destination: "/de/leistungen", statusCode: 301 },
    ];
  },
};

module.exports = nextConfig;
