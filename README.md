# Owner's Rep Consulting Platform

This template helps construction consultants manage inquiries, bookings, client agreements, time entries and invoices. Consultants can publish their rates and maintain a directory of partner businesses.

Signing is disabled by default. The [agreement rules](lib/agreements/execution.ts) block execution while the contracting party is unresolved. The [database migration](drizzle/migrations/0012_lumpy_bucky.sql) defines triggers that protect signed records. The [integrity tests](tests/migration-integrity.test.ts) check that the migration retains those safeguards.

All branding, people, places, partner businesses, and photos in this repo are
placeholders ("Acme Advisory", "Alex Builder", "Anytown", `*.example.com`,
`555` phone numbers, grey placeholder images). Replace them before going live.

## From a consultation to an invoice

In a local test workspace, book a consultation at `/consulting/schedule`. Review the engagement, record the required jurisdiction review, and compare time entries with the draft invoice. Keep signing disabled until the contracting party has been confirmed.

[Set up locally](#quick-start) · [See more engineering samples](https://github.com/davidolverson/davidolverson/blob/main/ENGINEERING.md) · [Discuss consulting operations with MGT](mailto:david@moderngrindtech.com?subject=consulting%20operations)

## Features

**Public site**

- Home, about, consulting hub with per-service pages, published rates,
  working principles, partner/collaboration page
- Self-serve booking (`/consulting/schedule`) with ICS invites and a
  tokenized manage/cancel link (`/b/<token>`)
- Consulting inquiry form with phone-consent capture (versioned disclosures)
  and rate limiting
- Connected-network page (`/network`) driven by admin-managed entries, with
  host-allowlisted outbound links, optional attributed prices with expiry,
  and a separate network inquiry form
- JSON-LD, sitemap, robots, security headers, light/dark theme, optional
  Plausible analytics disclosed on `/privacy`

**Admin (`/admin`, email + password auth)**

- Leads inbox (consulting and network leads kept separate) with status workflow
- Clients and engagements, hourly time log, expenses with optional markup
- Versioned agreement templates and a record of the terms, signer and timestamp for executed agreements
- Jurisdiction review per engagement that must be recorded before work is billable
- Invoices: numbered, frozen at issue, printable, CSV export, public pay link
  (`/i/<token>`), voids, payments ledger
- Published-rate settings with an audit trail of rate changes
- Booking calendar and availability editor
- Network directory editor, testimonials, managed site photos, help page

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript (strict)
- Tailwind CSS v4 + shadcn/ui + next-themes
- Better Auth (email + password, public sign-up disabled by default)
- Drizzle ORM + `postgres` driver, PostgreSQL 14+
- Resend for transactional email (optional; falls back to console logs)
- Vitest; GitHub Actions CI (typecheck, lint, test, build)
- Multi-stage Dockerfile producing a standalone Node 22 server

## Quick start

Requires Node 22.19+ (npm 10) and a PostgreSQL 14+ database.

```bash
# 1. install dependencies
npm ci

# 2. configure environment
cp .env.example .env.local
#   then edit .env.local (at minimum DATABASE_URL and BETTER_AUTH_SECRET)

# 3. create the schema
npm run db:migrate

# 4. (optional) seed the demo network entries (all unpublished)
npx dotenv -e .env.local -- tsx ./scripts/seed-network.ts

# 5. run the dev server
npm run dev
```

### First admin user

Public registration is disabled in [the authentication settings](lib/auth/server.ts). Provision the first administrator in a private setup environment before launch. Verify that public registration stays disabled and sign in at `/admin/login`.

### Build and checks

```bash
npm run build      # production build (standalone output)
npm run start      # serve the build
npm run typecheck
npm run lint
npm test
```

The `scripts/verify-*.sh` scripts exercise database constraints and triggers
against a disposable Postgres container (Docker required); see each script's
header for usage.

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string (app, drizzle-kit, migrations, seed) |
| `BETTER_AUTH_SECRET` | yes | Secret used by Better Auth to sign sessions |
| `BETTER_AUTH_URL` | yes in prod | Public base URL Better Auth uses (default `http://localhost:3000`) |
| `NEXT_PUBLIC_APP_URL` | yes in prod | Public base URL for canonical links, sitemap, JSON-LD, email links |
| `RESEND_API_KEY` | no | Enables email delivery via Resend; without it notifications are logged |
| `NOTIFY_EMAIL` | no | Inbox that receives lead and booking notifications |
| `NOTIFY_FROM` | no | Sender address (must be on a Resend-verified domain) |
| `INVOICE_EMAIL_DEV_OVERRIDE` | no | Dev only: redirect all invoice emails to this mailbox |
| `NEXT_PUBLIC_PLAUSIBLE_DOMAIN` | no | Turns on Plausible analytics for this domain |
| `NEXT_PUBLIC_PLAUSIBLE_SCRIPT` | no | Custom / self-hosted Plausible script URL |

`NEXT_PUBLIC_*` values are baked in at build time.

## Database scripts

| Script | Purpose |
|---|---|
| `npm run db:generate` | Generate a new Drizzle migration from schema changes |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:push` | Push schema directly (dev only) |
| `npm run db:studio` | Open Drizzle Studio |
| `npm run auth:generate` | Regenerate `lib/db/schema/auth.ts` from the Better Auth config |

Migration `0012` contains hand-written PL/pgSQL triggers for agreement
immutability; never regenerate it (`tests/migration-integrity.test.ts` guards this).

## Deploy

The `Dockerfile` builds a standalone Next.js server on port 3000 and works on
any Docker host (Coolify, Fly, Render, a VPS, etc.):

1. Provision PostgreSQL and set `DATABASE_URL`.
2. Set `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `NEXT_PUBLIC_APP_URL`, plus the
   optional email / analytics variables.
3. Build and run the container; health check path is `/api/health`.
4. Run `npm run db:migrate` once against the production database from a
   trusted shell (not on every container boot).
5. Verify administrator access before making the site public.

## Customizing the placeholder branding

- `lib/contact.ts` - phone and email used site-wide
- `lib/about.ts` - operator bio, figures, profile links
- `lib/consulting.ts`, `lib/consulting-terms.ts`, `lib/rate.ts` - practice copy, terms, rate
- `lib/network.ts`, `lib/network-seed.ts` - allowed partner keys/hosts and demo entries
- `lib/agreements/templates.ts` - engagement agreement template (append-only; add a
  new version instead of editing, and resolve the contracting-party placeholder
  before enabling execution in `lib/agreements/execution.ts`)
- `lib/invoicing/settings.ts`, `lib/scheduling/settings.ts` - invoice prefix,
  "from" block, booking defaults
- `components/brand/logo.tsx`, `app/icon.svg`, `public/img/brand/*`, `public/*.png` -
  logo and icons
- `components/brand/structured-data.tsx` - JSON-LD business details
- `app/(marketing)/privacy`, `app/(marketing)/terms` - legal pages
- `public/img/**` - grey placeholder photos (update the hash ledger in
  `tests/public-claims.test.ts` after reviewing any replacement image)
- `app/globals.css` - brand color tokens; see `DESIGN.md`

Nothing in this template is legal advice. Review the agreement template,
consent disclosures, and licensing language with counsel for your jurisdiction.

## License

MIT - see [LICENSE](LICENSE).
