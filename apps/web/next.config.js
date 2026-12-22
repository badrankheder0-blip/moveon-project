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
  /**
   * The site's public address, for canonical links, hreflang and the sitemap
   * (lib/site/seo.ts): NEXT_PUBLIC_SITE_URL, else WEB_ORIGIN, which the
   * server's .env always holds. Without them every canonical named localhost.
   */
  "NEXT_PUBLIC_SITE_URL",
  "WEB_ORIGIN",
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

  for (const key of ["NEXT_PUBLIC_SITE_URL", "WEB_ORIGIN"]) {
    if (!process.env[key] && fromFile[key]) process.env[key] = fromFile[key];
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

  /** No "X-Powered-By: Next.js": it tells an attacker which advisories to try. */
  poweredByHeader: false,

  /**
   * Linting is its own step (`pnpm lint`, ESLint 9 with eslint.config.mjs).
   * The copy built into `next build` cannot find Next's plugins in pnpm's
   * layout and printed "⨯ ESLint: Failed to load plugin" on every build.
   * Types are still checked during the build.
   */
  eslint: { ignoreDuringBuilds: true },

  /**
   * Title, description and canonical always go into <head>. Next streams
   * metadata into the body for browsers it does not know as "limited" bots;
   * crawlers and link previews that read only <head> then saw no
   * description on dynamic pages such as the guides.
   */
  htmlLimitedBots: /.*/,

  experimental: {
    // How long a visited page is reused inside an open tab: 30 s, not five
    // minutes, so what the office has just published shows.
    staleTimes: { dynamic: 0, static: 30 },
  },

  /**
   * The image optimizer resizes the site's own photos for `srcSet`
   * (lib/site/responsive.ts) and nothing else: only files under /images,
   * never a remote URL, never SVG, WebP out (no AVIF decoding).
   */
  images: {
    localPatterns: [{ pathname: "/images/**", search: "" }],
    remotePatterns: [],
    formats: ["image/webp"],
    deviceSizes: [640, 828, 1080, 1920],
    // The header logo (about 50–90 px drawn): 128 and 256 cover normal and sharp screens.
    imageSizes: [128, 256],
    qualities: [75],
    dangerouslyAllowSVG: false,
    minimumCacheTTL: 60 * 60 * 24 * 30,
  },

  /**
   * Security headers on every page and file the site serves.
   *
   * - Framing: only by the site itself (the dashboard's live preview frames
   *   the website); any other site embedding /konto or /admin to trick a
   *   click is refused. `frame-ancestors` for current browsers,
   *   X-Frame-Options for old ones.
   * - nosniff: a file is only ever run as the type it was served as.
   * - Referrer-Policy: other sites see the origin, never a path with a token
   *   or a booking reference in it.
   * - HSTS: browsers keep to HTTPS once they have seen the site on it
   *   (ignored over plain HTTP, so local development is unaffected).
   * - Permissions-Policy: features the site never uses stay switched off,
   *   even for a script that should not be there.
   *
   * A full script CSP is not set here: Next's inline scripts and Google Maps
   * would need nonces throughout, and a half-working CSP breaks pages.
   */
  async headers() {
    // Pages are always asked for again; an unchanged one costs a 304. Next's
    // own header (s-maxage, stale-while-revalidate for a year) is meant for a
    // CDN, but a browser honours it too and showed the page of an earlier
    // release first. Script files keep their year: their names change.
    const fresh = [{ key: "Cache-Control", value: "private, no-cache, max-age=0, must-revalidate" }];
    const never = [{ key: "Cache-Control", value: "private, no-store" }];
    return [
      { source: "/:locale(de|en|ar|tr)", headers: fresh },
      { source: "/:locale(de|en|ar|tr)/:path*", headers: fresh },
      { source: "/:locale(de|en|ar|tr)/:area(admin|konto|crew)", headers: never },
      { source: "/:locale(de|en|ar|tr)/:area(admin|konto|crew)/:path*", headers: never },
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
        ],
      },
    ];
  },

  /**
   * Pages taken off the site, sent on permanently (301) so old links and
   * search results still land somewhere useful.
   *
   * The moving plan (/so-funktioniert, "Umzugsplan") was removed; its visitors
   * go to the services page. Both with and without a language prefix — the
   * middleware adds the prefix to a bare path, and this answers either form.
   *
   * The old calculator's checkout (/buchen) went when every booking moved to
   * the booking planner (/rechner); a bookmark lands there, with any plan in progress.
   */
  async redirects() {
    return [
      { source: "/:locale(de|en|ar|tr)/so-funktioniert", destination: "/:locale/leistungen", statusCode: 301 },
      { source: "/so-funktioniert", destination: "/de/leistungen", statusCode: 301 },
      { source: "/:locale(de|en|ar|tr)/buchen", destination: "/:locale/rechner", statusCode: 301 },
      { source: "/buchen", destination: "/de/rechner", statusCode: 301 },
    ];
  },
};

module.exports = nextConfig;
