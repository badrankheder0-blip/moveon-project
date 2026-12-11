# m.on — Monorepo

A pnpm + Turborepo monorepo containing the m.on backend API and web
frontend: online quotes, booking and dispatch for moving, disposal and cleaning
services in North Rhine-Westphalia.

## Tech Stack

- **Runtime:** Node.js 20+, TypeScript 5.9 (strict)
- **Framework:** Express 4
- **Database:** PostgreSQL 16 + Drizzle ORM
- **Cache / rate limiting / pub-sub:** Redis 7
- **Validation:** Zod at every request boundary
- **Auth:** JWT issued and verified by this API — access tokens (HS256, 15 min)
  plus opaque, rotating refresh tokens stored hashed
- **Package manager:** pnpm 10.4
- **Orchestration:** Turborepo 2

---

## Folder Structure

```
.
├── apps/
│   ├── api/                # Express backend — all business logic + realtime gateway
│   └── web/                # Next.js frontend — calls the API through the SDK
│
├── packages/
│   ├── auth/               # Argon2id password hashing, JWT sign/verify
│   ├── config/             # Zod-validated environment loading
│   ├── client/             # Typed SDK the frontend calls the API with
│   ├── core/               # Pure domain logic: pricing, dates, holidays, availability
│   ├── db/                 # Drizzle schema, client, migrations, seed
│   └── typescript-config/  # Shared tsconfig bases
│
├── docker-compose.dev.yml  # Local PostgreSQL + Redis
├── turbo.json
└── .env.example
```

---

## Architecture

The backend owns every write. The browser never calculates a price, asserts a
role, or writes to the database — a deliberate reversal of the previous design,
where all 51 database writes ran client-side against a public key.

```
Browser ──HTTPS──► Express API ──► PostgreSQL
                        │
                        ├──► Redis      (rate limits, cache, pub/sub)
                        └──► SMTP / Anthropic / Geocoding
```

### Packages

#### `packages/core` — `@mon/core`

Pure, dependency-free domain logic. Every function is deterministic and unit
tested, which is what makes a disputed invoice reproducible.

| Module | Responsibility |
| --- | --- |
| `money` | Exact arithmetic in integer cents. Never floats. |
| `calendar-date` | A calendar day is a `"YYYY-MM-DD"` label, never routed through UTC. |
| `holidays` | German/NRW public holidays computed from Easter for any year. |
| `availability` | Day classification: past, too soon, closed, holiday, blocked, full, free. |
| `pricing` | The single pricing engine. One implementation, server-side only. |

#### `packages/client` — `@mon/client`

The typed SDK. The frontend calls the Express API **directly** through this —
there are deliberately no Next.js route handlers proxying the backend, which
would duplicate every endpoint, hide real status codes, and add a network hop
for no benefit.

```ts
const sdk = createSdk({ baseUrl: process.env.NEXT_PUBLIC_API_URL!, tokens });

const quote = await sdk.quotes.create({ serviceType: "moving", /* … */ });
const order = await sdk.orders.create({ quoteId: quote.id, /* … */ });
```

It attaches the access token, refreshes once transparently on a 401
(de-duplicating concurrent refreshes, so the server's reuse detection is not
tripped), times requests out, and throws a typed `ApiError` carrying the API's
machine-readable `code` — callers branch on `code`, never on message text.

Request and response types come from `@mon/core`, so a change to
`QuoteInput` breaks the frontend build rather than failing at runtime.

#### `packages/auth` — `@mon/auth`

- `hashPassword` / `verifyPassword` — Argon2id at the OWASP 2024 baseline,
  with transparent re-hashing when parameters are strengthened.
- `signAccessToken` / `verifyAccessToken` — HS256, issuer and audience checked,
  payload shape validated after the signature.
- `generateRefreshToken` — 256 bits of CSPRNG entropy, stored as a SHA-256 hash.

#### `packages/db` — `@mon/db`

Drizzle schema across 23 tables. Money is `numeric(10,2)`; booking days are
`date`; order status, roles and service types are Postgres enums so an invalid
value is a write error rather than a silent typo.

---

## API

Base URL `http://localhost:4000`. All errors share one shape:

```json
{ "error": { "code": "INVALID_CREDENTIALS", "message": "…", "requestId": "…" } }
```

### Auth — `/api/auth`

| Endpoint | Auth | Description |
| --- | --- | --- |
| `POST /register` | — | Create an account. `role` is always `customer`; a client cannot set it. |
| `POST /login` | — | Exchange credentials for a token pair. |
| `POST /refresh` | — | Rotate the refresh token. Replaying a rotated token revokes every session for that user. |
| `POST /logout` | — | Revoke one device's session. |
| `GET  /me` | Bearer | The verified identity from the token. |
| `GET  /sessions` | Bearer | List live sessions, so a user can see their devices. |
| `POST /change-password` | Bearer | Change password and revoke all other sessions. |
| `POST /request-password-reset` | — | Email a reset link. Always answers `202`, even for an unknown address — a different answer would make this an account-enumeration oracle. |
| `POST /confirm-password-reset` | — | Set a new password from the link's token and revoke every session. Does not sign the caller in: they proved control of the mailbox, not of the account. |
| `POST /send-verification` | Bearer | Send (or re-send) the address-confirmation link. `409` if already confirmed. |
| `POST /verify-email` | — | Confirm an address from the link. Unauthenticated on purpose — the link is opened from a mail client, often on a device that has never signed in. |
| `POST /otp/request` | — | Email a six-digit login code, valid 10 minutes. Same `202` for every address, for the same reason as the reset. |
| `POST /otp/verify` | — | Exchange a correct code for a full session. Five wrong guesses kill the code, counted on the row rather than per IP. |

### Quotes — `/api/quotes`

| Endpoint | Auth | Description |
| --- | --- | --- |
| `POST /` | optional | Price a job. The client sends the job description and receives a breakdown — never a price, and never the rate card. |
| `GET /:id` | optional | Fetch a quote. Anonymous quotes are readable by whoever holds the id. |

### Orders — `/api/orders`

| Endpoint | Auth | Description |
| --- | --- | --- |
| `POST /` | Bearer | Book a quote. Price is re-read from the stored quote. Pickup and destination must lie in a service zone (`422 OUTSIDE_SERVICE_AREA`, nothing saved); the order is assigned to the team responsible for the pickup's zone. The day is re-checked under a lock (closed days only — there is no daily limit). |
| `GET /` | Bearer | Paginated list. Customers see only their own; staff see all. Filters: `status`, `search`, `dateField` (`created` booking date / `scheduled` execution date) with `from`/`to`. |
| `GET /export` | `orders.read` | Every order behind the same filters, for the Excel/PDF downloads. Logged in the audit trail with page, filters and format. |
| `GET /:id` | Bearer | One order. Returns 404 rather than 403 for someone else's. |
| `PATCH /:id/status` | staff | Change status through the state machine. |
| `POST /:id/cancel` | Bearer | Cancel. The fee is computed server-side from the published terms. |

### Availability — `/api/availability`

| Endpoint | Auth | Description |
| --- | --- | --- |
| `GET /` | — | Month calendar. Advisory only. No daily limit: a day is free unless it is Sunday, a public holiday or closed by the office. |
| `GET /admin` | `orders.read` | The admin calendar's days: jobs per day (information only), holiday, Sunday, closed with reason. |
| `PATCH /days/:day` | `availability.write` | Close a day with a reason, or open it again. |
| `POST /blocked` | `availability.write` | Close a day (with a reason). |
| `DELETE /blocked/:day` | `availability.write` | Open a day again (public holidays are generated, not removable here). |

### Approvals — `/api/approvals`

| Endpoint | Auth | Description |
| --- | --- | --- |
| `GET /policy` | money pages | Whether the caller's invoice / report actions wait for the owner. |
| `GET /?scope=mine\|all` | money pages | The caller's own requests; `all` is the owner's alone. |
| `POST /:id/approve`, `POST /:id/reject` | owner | Decide. Approving runs the stored request; rejecting (optional `note`) changes nothing. |
| `POST /exports` | the table's capability | Ask for an export (`export.data`: any dashboard table; `export.datev`). `200 { required: false }` for the owner; `202` with the request for everyone else. |

### Exports — `/api/exports`

| Endpoint | Auth | Description |
| --- | --- | --- |
| `GET /:dataset?format=excel\|pdf&filters=<JSON>&lang=&approvalId=` | the table's capability | The rows of one dashboard table (orders, reports, customers, quotes, inbox, invoices, claims, reviews, staff, users, discounts, catalog, applications, audit) behind the page's filters. Anyone but the owner needs an approved, unused request for exactly this table, filters and format. Every export is logged (`data.exported`). |

### Invoice import — `POST /api/invoices/import`

CSV or Excel (`.xlsx`) with the column `Auftrag` (order number) and optionally
`Bezahlt am`; German, English, Arabic and Turkish column labels are accepted.
Upload multipart fields `file` (up to 10 MB, 500 rows) and `preview` (`true` or
`false`). The original JSON `{ fileName, csv, preview }` contract remains supported.
`preview: true` checks the whole file and lists every problem (422) or what
each row will do. For anyone but the owner the import waits for approval (202);
it is all or nothing, checked again when approved, and logged (`invoice.imported`).
Amounts come from existing orders, not uploaded cells. Formula cells in the
order/payment columns are refused. This is not an external expense-invoice importer.

The same admin dialog also accepts PDF and Excel originals as attachments to
an explicitly selected existing invoice (`POST /api/invoices/:id/files`). This
does not extract amounts, create invoices or change payment status. PDF/OCR
invoice-data extraction is not implemented.

### Formatted invoice exports

The shared Excel button downloads a real XLSX workbook with localized headings
and statuses, native numeric/date cells, fitted columns, wrapping, filters and
frozen headings. Arabic worksheets use right-to-left layout. The dataset API
includes a base64 `xlsx` field for `format=excel`; PDF responses are unchanged.

The accountant export offers an XLSX monthly overview and a separate DATEV CSV
for import. `GET /api/invoices/export/datev?month=YYYY-MM` keeps the original
German Windows-1252 EXTF format; `format=xlsx&lang=de|en|ar|tr` returns the overview.
Existing CSV approvals remain valid; XLSX approvals also bind the selected language.

### Health

| Endpoint | Description |
| --- | --- |
| `GET /health` | Liveness. Touches nothing. |
| `GET /health/ready` | Readiness — returns 503 when Postgres or Redis is down. |

### Rate limits

Shared across instances via Redis, so limits cannot be multiplied by process count.

| Scope | Limit |
| --- | --- |
| `auth` (login, register, password change) | 10 / 15 min |
| `chat` | 12 / min |
| `quote` | 30 / min |
| `geocoding` | 30 / min |
| `upload` (dashboard photo uploads) | 30 / 10 min |
| global | 300 / min |

---

## Real-time

A Socket.IO gateway shares the API's HTTP server at `/realtime`, with a Redis
adapter so it scales past one instance.

- **The socket is authenticated, not just the page.** The JWT is verified during
  the handshake; an unauthenticated connection is refused.
- **The client never picks its own rooms.** Membership follows from the verified
  identity, so a customer cannot subscribe to someone else's order by guessing an id.
- **Events are emitted after commit**, so no client is told about a change the
  database rolled back.
- **Every event carries a per-room sequence number**, so a client can detect a gap
  after a reconnect.

| Event | Rooms |
| --- | --- |
| `order.created` | `role:staff`, `user:{id}` |
| `order.status_changed` | `role:staff`, `user:{id}`, `order:{id}` |
| `order.confirmed` / `cancelled` / `completed` | as above |
| `availability.changed` | `month:YYYY-MM` |
| `payment.recorded`, `chat.message`, `complaint.message` | scoped per entity |

On the frontend: `useSocket()`, `useRealtimeEvent()`, `useOrderUpdates()` and
`useAvailabilityUpdates()` in `apps/web/lib/useRealtime.ts`.

---

## Getting Started

### 1. Install

```sh
pnpm install
```

### 2. Configure

```sh
cp .env.example .env
```

Then set your database credentials in `DATABASE_URL` and generate two distinct
JWT secrets:

```sh
openssl rand -base64 48   # JWT_ACCESS_SECRET
openssl rand -base64 48   # JWT_REFRESH_SECRET
```

`.env` is gitignored and must never be committed.

### 3. Start Postgres and Redis

```sh
pnpm db:up
```

Postgres listens on `POSTGRES_PORT` (default `5432`) and Redis on `6390`.

> **Ports on this machine.** Other projects already hold `3000` (nginx), `6379`
> (Redis) and `5432` (a Homebrew Postgres serving other databases). So this
> project uses `3200` for the web app, `6390` for Redis, and `POSTGRES_PORT=5433`
> in `.env` for its container — set it before `pnpm db:up`, and keep
> `DATABASE_URL` in agreement with it. Two Postgres servers on one port fails at
> container start with a bind error, which is the good case; the bad one is
> connecting to the wrong server and migrating somebody else's database.
>
> `WEB_ORIGIN` in `.env` must always match the web app's actual origin, or the
> browser blocks every API call with a CORS error.

### 4. Migrate

```sh
pnpm db:migrate
```

### 5. Seed reference data

```sh
pnpm seed
```

### 6. Run

```sh
pnpm dev          # everything
pnpm dev:api      # API only
```

---

## Keeping in sync with Figma

The website is built from the M.io Figma file. `design/figma-sync.json` records
which saved version of that file the code implements.

```sh
pnpm figma:check         # frames added, removed, moved or edited since that version
pnpm figma:mark-synced   # after implementing them: record the current version
```

`figma:check` needs `FIGMA_TOKEN` (a Figma personal access token) in the root
`.env`. Tokens expire, so an HTTP 403 means it is time for a new one. Whole-file
reads are rate-limited per seat; on a View or Collab seat Figma allows only a
few a month, and the script reports when the block lifts rather than waiting.
Downloaded versions are cached in `.figma-cache/`.

After changing copy seeds in `packages/db/src/*-content.ts`, apply them to an
existing database with `pnpm --filter @mon/db seed:home --force` (add
`--section=<name>` to limit it, `--prune` to drop rows the seed no longer has).

---

## Connecting the frontend to the API

Everything goes through the typed SDK. There are no Next.js route handlers, and
no component builds a URL by hand.

```tsx
"use client";

import { useApi } from "@/lib/api";

export function Example() {
  const { sdk, user, signIn, signOut } = useApi();

  // Anonymous — the calculator works without an account
  const quote = await sdk.quotes.create({ serviceType: "moving", /* … */ });

  // Authenticated — the token is attached automatically
  const orders = await sdk.orders.list({ limit: 25 });

  // Live updates
  useRealtimeEvent("order.created", (envelope) => { /* … */ });
}
```

### Handling errors

Branch on `code`, never on the message text:

```ts
try {
  await sdk.orders.create(input);
} catch (error) {
  if (error instanceof ApiError) {
    if (error.code === "SLOT_TAKEN") { /* the day was closed meanwhile */ }
    if (error.code === "OUTSIDE_SERVICE_AREA") { /* we don't serve this address */ }
    if (error.code === "QUOTE_EXPIRED") { /* re-price */ }
    if (error.code === "VALIDATION_FAILED") {
      // error.fieldIssues → [{ path, message }] for form fields
    }
  }
}
```

### Hooks available

| Hook | Purpose |
| --- | --- |
| `useApi()` | SDK instance, current user, `signIn` / `signUp` / `signOut` |
| `useSdk()` | The SDK alone |
| `useSocket()` | Raw socket plus connection status |
| `useRealtimeEvent(event, fn)` | Subscribe to one event |
| `useOrderUpdates(id, fn)` | Live status for one order |
| `useAvailabilityUpdates(month, fn)` | Calendar refresh when a day fills |
| `useQuote(input)` | Debounced live pricing |
| `useAvailability(month)` | Month calendar, live |

---

## Outbound email

Mail goes out over SMTP through `@mon/mailer`. The package renders a
template and hands the result to a transport; `MAIL_DRIVER` picks which one.

| Driver | What it does |
| --- | --- |
| `log` | Writes each message to `MAIL_OUTBOX_DIR` as an openable `.html` file and sends nothing. The default outside production. |
| `smtp` | Real delivery over a pooled TLS connection, with two retries on transient failures only. Required in production. |

`log` is not a stub — it is what makes local work possible. Development needs no
credentials, the test suite cannot email a customer by accident, and a network
that blocks outbound SMTP stops being a blocker. It reports `delivered: false`
so a caller can tell that nothing left the machine.

### Templates

Three so far — `otp`, `verify-email`, `password-reset` — each in German,
English, Arabic and Turkish, with an obligatory plain-text alternative (an
HTML-only message reads as bulk mail to every spam filter). Arabic renders
right-to-left, while a one-time code stays `dir="ltr"` inside it: letting an RTL
context reorder the digits hands the customer a code that does not work.

Templates are registered in `packages/mailer/src/templates/registry.ts`, and
`mailer.send` is generic over the key — asking for `otp` with a reset payload
does not compile.

### Setting it up with Namecheap Private Email

1. **DNS first**, because it takes time to propagate. In Advanced DNS for the
   sending domain, use *Auto-configure EMAIL records* → Private Email. That adds
   the MX records and SPF. Add DKIM from the Private Email dashboard, and a
   `_dmarc` TXT record of `v=DMARC1; p=none; rua=mailto:<your address>` —
   tighten `p` once reports look clean. Without these, valid credentials still
   produce mail that lands in spam.
2. **Use an application password**, not the mailbox's master password.
3. **Single-quote it in the env file.** These passwords routinely contain `#`,
   which dotenv reads as the start of a comment and truncates. The symptom is an
   authentication failure with a password that looks correct on screen.
4. `MAIL_FROM` must be on the same domain as `SMTP_USER`, or SPF will not align
   and the message is treated as spoofed.

Host is `mail.privateemail.com`, port 465 with `SMTP_SECURE=true`, or 587 with
`SMTP_SECURE=false`. Unencrypted connections are refused by the server.

### Checking whether it works

```bash
GET  /api/admin/mail/status   # driver, and whether it can connect and authenticate
POST /api/admin/mail/test     # sends a message with an inert 000000 code
```

Both need the `settings.write` permission. In production the config schema
refuses to start at all when `MAIL_DRIVER=smtp` without a host, user and
password — a deployment that boots and silently drops every password reset is
worse than one that refuses to boot.

**If sending times out locally**, check the port before suspecting the code:

```bash
nc -vz mail.privateemail.com 465
```

Most home and mobile networks block outbound 25, 465 and 587. There is no way
around that from the client side — Private Email offers no alternative port — so
verify real delivery from the server, and develop against `MAIL_DRIVER=log`.

## Photo uploads

Page photos are image content blocks; an editor can paste a path or URL, or,
once S3 is configured, press **Upload photo** in *Website → Content*. The file
goes to the API, which reads its type from the bytes (JPEG, PNG, WebP or AVIF
only — SVG is refused because it can carry script), caps it at 8 MB, and writes
it to `uploads/<yyyy>/<mm>/<uuid>.<ext>` with the detected `Content-Type` and
`Cache-Control: public, max-age=31536000, immutable`. The returned URL fills the
field; the editor then saves with ✓ as for a pasted URL.

```bash
GET  /api/site/uploads   # { enabled, maxBytes } — the dashboard hides the button when false
POST /api/site/uploads   # multipart/form-data, one field "file" → 201 { url }
```

Both need `content.write`. Errors: 413 `PAYLOAD_TOO_LARGE`, 415
`UNSUPPORTED_MEDIA_TYPE`, 503 `SERVICE_UNAVAILABLE` (the message names the
missing variables). Every upload is written to the audit log as
`site.image_uploaded`.

### Locally: MinIO

`scripts/minio-dev.sh` runs MinIO as the S3-compatible store for development,
so the upload button works without an AWS account:

```sh
pnpm minio:up       # also runs as part of `pnpm db:up`
pnpm minio:status
pnpm minio:down
```

It needs the Homebrew build — `brew install minio minio-mc`. MinIO's own Docker
image is no longer pullable without an account, which is why this is not a
service in `docker-compose.dev.yml` like Postgres and Redis.

It is served over **TLS on purpose**: the API only accepts an `https:` URL (or
a `/images/` path) for a photo, so a plain-http store would upload fine and
then be refused on save. The certificate in `infra/minio/certs` is self-signed
and local only; `apps/api`'s `dev` script points `NODE_EXTRA_CA_CERTS` at it so
the API trusts it. Regenerate it with:

```sh
openssl req -new -x509 -nodes -days 3650 -newkey rsa:2048 \
  -keyout infra/minio/certs/private.key -out infra/minio/certs/public.crt \
  -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
```

> **The browser will not show these images until you trust that certificate.**
> The API reads and writes them fine, and `pnpm test:flows` proves the whole
> path, but Chrome refuses a self-signed origin, so an uploaded photo renders
> broken on the local site. Either trust it once —
> `sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain infra/minio/certs/public.crt`
> — or ignore it: in production the store sits behind a real certificate and
> nothing here applies.

In production set `S3_ENDPOINT` to the real MinIO (or leave it blank for AWS)
and `S3_PUBLIC_BASE_URL` to the https origin files are served from.

Uploads are off until `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID` and
`S3_SECRET_ACCESS_KEY` are all set. To set them up:

1. **Create the bucket** in the region closest to visitors (e.g. `eu-central-1`).
2. **Make `uploads/` publicly readable**, one of two ways:
   - *CloudFront (preferred).* Keep *Block Public Access* on, create a
     distribution with the bucket as an origin using Origin Access Control, and
     set `S3_PUBLIC_BASE_URL` to the distribution's `https://…` URL (or your own
     domain on it). Files are then cached near visitors and the bucket itself
     stays private.
   - *Bucket policy.* Turn off *Block public access* for bucket policies and add

     ```json
     { "Version": "2012-10-17", "Statement": [{
         "Effect": "Allow", "Principal": "*", "Action": "s3:GetObject",
         "Resource": "arn:aws:s3:::<bucket>/uploads/*" }] }
     ```

     Leave `S3_PUBLIC_BASE_URL` blank to use
     `https://<bucket>.s3.<region>.amazonaws.com`.
3. **Create an IAM user for the API** with only this policy, and put its access
   key in the env file:

   ```json
   { "Version": "2012-10-17", "Statement": [{
       "Effect": "Allow", "Action": "s3:PutObject",
       "Resource": "arn:aws:s3:::<bucket>/uploads/*" }] }
   ```

   The API never reads, lists or deletes, so a leaked key can write under
   `uploads/` and nothing else — not delete, not list, not touch the rest of the
   bucket. Rotate it if it leaks: it could still overwrite a photo whose URL it
   knows. Turning on bucket versioning makes such an overwrite recoverable.
4. **No CORS rule is needed.** The browser sends the file to the API, not to the
   bucket; that is also what lets the API check the bytes before anything is
   stored.

`S3_ENDPOINT` is only for an S3-compatible store (MinIO, R2); when it is set the
client uses path-style addressing. Note that the site renders only `https://`
image URLs, so a local store served over plain http accepts uploads whose URLs
the image field then refuses — put it behind https, or test the upload call on
its own.

An uploaded photo that is never saved to a page stays in the bucket; clean those
up with a lifecycle rule if it matters.

## Moving the database to a server

The database runs locally in Docker and is built to transfer without surprises.

### The schema does not need to be copied

It is reproducible from the Drizzle migrations in `packages/db/drizzle/`. A fresh
server needs only:

```sh
pnpm db:migrate    # creates all 23 tables, enums, indexes and constraints
pnpm seed          # rate card, catalog, holidays, discount codes, FAQ, admin
```

That is the preferred route for a first deployment: no dump to carry, and the
server ends up at a known, version-controlled schema.

### When the local data must come along

```sh
pnpm db:dump                  # → backups/mon-<timestamp>.dump
pnpm db:dump --schema-only    # structure only
pnpm db:dump --data-only      # rows only
```

The dump is PostgreSQL custom format: compressed, and selectively restorable.
If `pg_dump` is not installed on your machine, the script runs it inside the
Postgres container instead — no separate install needed on Windows or macOS.

Then on the server:

```sh
scp backups/mon-<timestamp>.dump user@server:/tmp/
ssh user@server
pnpm db:restore /tmp/mon-<timestamp>.dump
pnpm db:migrate               # confirm the schema is at the latest migration
```

`--clean` drops existing objects first and is deliberately opt-in. Against a
production database, or with `--clean`, the restore asks you to type the
database name before it proceeds.

### Running on the server

```sh
cp .env.production.example .env.production   # then fill it in
pnpm prod:up                                 # build and start everything
pnpm prod:logs                               # follow the API log
```

`docker-compose.prod.yml` differs from the development file in ways that matter:

- **No default credentials.** Every secret uses `${VAR:?...}`, so compose refuses
  to start rather than falling back to a value published in this repository.
- **The database is not exposed.** Postgres and Redis have no port mapping at all;
  they are reachable only on the internal network. Connect for maintenance over an
  SSH tunnel: `ssh -L 5433:localhost:5432 user@server`.
- **The API binds to loopback**, so a reverse proxy on the host terminates TLS.
- **Migrations run as their own service**, once, before the API starts.

### Generate fresh secrets for the server

Never reuse a development secret: anyone who has ever had the repository could
otherwise mint valid tokens.

```sh
openssl rand -base64 32   # POSTGRES_PASSWORD
openssl rand -base64 32   # REDIS_PASSWORD
openssl rand -base64 48   # JWT_ACCESS_SECRET
openssl rand -base64 48   # JWT_REFRESH_SECRET   (must differ from the access secret)
```

### Using a managed database instead

Set `DATABASE_URL` directly and delete the `postgres` service from
`docker-compose.prod.yml`. Managed providers require TLS:

```
DATABASE_URL=postgresql://user:pass@host:5432/mon?sslmode=require
```

### Backups

`pnpm db:dump` on the server writes to `backups/`, which is mounted into the
Postgres container. A nightly cron entry:

```
0 3 * * * cd /srv/mon && pnpm db:dump >> /var/log/mon-backup.log 2>&1
```

A backup you have never restored is a guess. Test one into a scratch database
before you need it.

---

## Scripts

| Command | Description |
| --- | --- |
| `pnpm dev` | Start all apps in watch mode |
| `pnpm build` | Build every package and app |
| `pnpm test` | Run all test suites |
| `pnpm check-types` | Type-check everything |
| `pnpm lint` | Lint everything |
| `pnpm format` | Format with Prettier |
| `pnpm db:up` / `db:down` | Start / stop Postgres + Redis (and MinIO) |
| `pnpm minio:up` / `minio:down` / `minio:status` | The local object store for uploads |
| `pnpm test:flows` | Drive every "edit in the dashboard → a visitor sees it" path |
| `pnpm db:reset` | Stop and **delete** the volumes |
| `pnpm db:dump` | Export the database to `backups/` |
| `pnpm db:restore <file>` | Restore a dump |
| `pnpm db:psql` | Open a psql shell in the container |
| `pnpm prod:up` / `prod:down` | Start / stop the production stack |
| `pnpm prod:logs` | Follow the production API log |
| `pnpm prod:migrate` | Run migrations on the server |
| `pnpm db:generate` | Generate a migration from schema changes |
| `pnpm db:migrate` | Apply pending migrations |
| `pnpm db:studio` | Open Drizzle Studio |
| `pnpm seed` | Seed reference data |

---

## The catalogue

*Dashboard → Catalogue* (`/admin/katalog`) holds everything the planner measures
and prices a job from. Three tabs, one table, edited in place:

| Tab | What it is | Where the customer meets it |
| --- | --- | --- |
| Möbel | Furniture, with transport, disposal, assembly and dismantling prices and a volume | The inventory search inside each room |
| Reinigung | What a clean is priced by, per room or per window | The cleaning scope step |
| Besondere Gegenstände | Items that need extra handling, priced per piece | "Besondere Gegenstände" on the Umfang step |

A special item carries a **code** (`piano`, `safe`, …) as well as a name. The
code is what a quote records and what its breakdown line is built from, so it
is fixed once created — renaming the item is safe, and an old quote still
resolves. Everything else about the row is editable, and a new one reaches the
planner and the pricing engine immediately.

These were six values hardcoded in `packages/core` until migration 0016 moved
them into `catalog_items`; `RATE_KEYS` no longer lists them, and they reach the
rate card as `sp_<code>` rows that are read fresh rather than cached, so a
change is never a TTL behind. Breakdowns stored before the move keep their
`line.special_<code>` keys, which still translate; new ones use `line.special`
with the item's name.

Retiring an item deactivates it: historical quotes and orders name items by id
or code, and an invoice has to stay reproducible. A retired name still blocks a
duplicate, because bringing it back is a switch rather than a new row.

---

## Design decisions worth knowing

**A calendar day is never a timestamp.** The previous implementation derived
booking days with `toISOString().slice(0, 10)`, which converts to UTC. Built at
local midnight in Germany, every day rolled back by one: clicking 15 July booked
14 July, and capacity was counted against the wrong day. `packages/core/calendar-date`
treats a day as a label, and the database columns are `date`. There are
regression tests pinning this.

**Public holidays are computed, not listed.** The old hardcoded set covered 2026
only; on 1 January 2027 every holiday would silently have become a bookable
working day. They are now derived from Easter for any year.

**The server prices, the client asks.** `POST /api/quotes` returns a persisted
`quote_id`; order creation references that id and the server re-reads the stored
total. The browser never states a price, and the rate card is never sent to it.

**There is no daily limit.** m.on is a platform with many partner companies
per city, so an open day takes every booking. A day is shut only by the closed
weekday (Sunday), a public holiday or the office closing it (with a reason).
Availability rules in `core` decide what to *render*; the booking re-checks
the day under a lock and returns `409 SLOT_TAKEN` if it was closed meanwhile.

**Service zones are the one source of truth for where we work.** The live map
draws them, the website's postcode checker and the booking form ask
`GET /api/zones/match`, and order creation refuses an address outside every
zone. Each zone can name its responsible team; a new order goes to the team of
its pickup's zone (longest matching postcode prefix first, then the first zone
— by sort order — whose drawn area contains the address).

**The audit trail is the owner's and append-only.** Only `super_admin` holds
`audit.read`. Entries are written server-side inside the transaction of the
change, and the database refuses any UPDATE, DELETE or TRUNCATE of
`audit_logs` (migration 0022).

**Sensitive actions wait for the owner.** Every export and every import by
anyone but the owner answers `202` with an approval request — always. Issuing
or changing an invoice and recording a payment by hand do the same for every
account the owner has not exempted (`users.approval_pages`). Approving runs the
stored request exactly; rejecting changes nothing. See
`apps/api/src/modules/approvals` and `apps/api/src/modules/exports`.

**Money is integer cents.** `numeric(10,2)` in Postgres, integer arithmetic in
the engine, formatted once at the edge.
