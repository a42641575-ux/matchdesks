# Deploy MatchDesks on Cloudflare (Workers Builds)

Vercel free tier exhausted? This repo targets **Cloudflare Workers** via
[`@opennextjs/cloudflare`](https://opennext.js.org/cloudflare) (OpenNext).

> **Why not `@cloudflare/next-on-pages`?** That package is deprecated, only
> supports the Edge runtime, and does **not** work with **Next.js 16** or
> **Prisma/Neon**. OpenNext is Cloudflare’s supported path for full Next.js +
> Node.js APIs on Workers.

## 1. Connect GitHub in Cloudflare

1. [Cloudflare Dashboard](https://dash.cloudflare.com) → **Workers & Pages** → **Create**
2. Choose **Workers** → **Connect to Git** → `a42641575-ux/matchdesks` → branch `main`
3. **Build settings** (Workers Builds):

| Setting | Value |
|---|---|
| **Build command** | `npm run pages:build` |
| **Deploy command** | `npx opennextjs-cloudflare deploy` |
| **Root directory** | `/` (repo root) |

`pages:build` runs `prisma migrate deploy` (best-effort) then
`opennextjs-cloudflare build` (which runs `next build` + Cloudflare adapter).

Alternative minimal build (no migrate in CI): set build command to
`npx opennextjs-cloudflare build` only — run migrations manually when schema changes.

## 2. Environment variables (Cloudflare dashboard)

Add these under **Settings → Variables and secrets** for **Production** (and
**Preview** if you use preview deploys). Mark secrets as **Encrypted**.

### Required

| Variable | Purpose | Example / notes |
|---|---|---|
| `DATABASE_URL` | Neon **pooled** URL (`-pooler` in host) for runtime + build | `postgresql://user:pass@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require` |
| `DIRECT_URL` | Neon **direct** URL (no `-pooler`) for `prisma migrate deploy` at build | `postgresql://user:pass@ep-xxx.region.aws.neon.tech/neondb?sslmode=require` |
| `NEXT_PUBLIC_SITE_URL` | Canonical site URL (metadata, sitemap, JSON-LD) | `https://matchdesks.com` |
| `ADMIN_SECRET` | Password for `/admin` moderation queue | Long random string |

### Strongly recommended (production)

| Variable | Purpose |
|---|---|
| `CRON_SECRET` | Bearer token for `/api/cron/expire-jobs` and `/api/cron/index-jobs` |
| `INDEXNOW_ADMIN_TOKEN` | Bearer token for manual `/api/indexnow` submissions |
| `GOOGLE_INDEXING_SERVICE_ACCOUNT` | Full JSON service account key (one line) for Google Indexing API |
| `BREVO_API_KEY` | Transactional email (admin notifications) |
| `CONTACT_FROM_EMAIL` | From address on verified Brevo domain, e.g. `hello@matchdesks.com` |
| `ADMIN_NOTIFY_EMAIL` | Inbox for admin alerts |

### Optional

| Variable | Purpose |
|---|---|
| `JOB_FEED_URL` | JSON job feed URL for `seed-feed` / ingestion scripts |
| `REQUIRE_MIGRATE` | Set to `1` to **fail** the build if `prisma migrate deploy` fails (default: soft-fail) |
| `NODE_VERSION` | Cloudflare usually auto-detects; use **20** or **22** if needed |

Copy values from your existing Vercel project → Settings → Environment Variables.

### Neon note

Cloudflare Workers reach Neon over the public internet. In Neon:
- Use the **pooled** connection string for `DATABASE_URL`
- Use the **direct** connection string for `DIRECT_URL`
- Ensure Neon is not blocking traffic (free-tier transfer limits)

If `DIRECT_URL` is missing at build time, `scripts/ensure-direct-url.mjs` derives
it from `DATABASE_URL` by stripping `-pooler` from the hostname (same as Vercel).

## 3. Custom domain

After first successful deploy:

1. Workers & Pages → **matchdesks** → **Settings** → **Domains & routes**
2. Add `matchdesks.com` and `www.matchdesks.com`
3. Update DNS at your registrar (or move DNS to Cloudflare):
   - Apex → Cloudflare worker route / CNAME flattening as instructed
   - `www` → redirect to apex (also configured in `next.config.ts`)

Turn off or pause the Vercel project so you do not serve two copies.

## 4. Cron jobs (replace Vercel Cron)

`vercel.json` crons do **not** run on Cloudflare. Schedule external HTTPS GETs:

| URL | Schedule (UTC) | Header |
|---|---|---|
| `https://matchdesks.com/api/cron/expire-jobs` | `0 3 * * *` | `Authorization: Bearer <CRON_SECRET>` |
| `https://matchdesks.com/api/cron/index-jobs` | `15 4 * * *` | `Authorization: Bearer <CRON_SECRET>` |

Options: [cron-job.org](https://cron-job.org), Cloudflare Cron Triggers (advanced),
or GitHub Actions on a schedule.

## 5. Local preview (optional)

```bash
npm run cf:preview
```

Requires `.dev.vars` with at least:

```
NEXTJS_ENV=development
DATABASE_URL=...
DIRECT_URL=...
```

## 6. Manual CLI deploy

```bash
npm run cf:deploy
```

Requires `wrangler login` and the same env vars (via dashboard or `wrangler secret put`).

## ISR / static pages

The same ISR setup as Vercel applies: ~3k newest jobs pre-built at deploy,
remaining job URLs built on first request and cached (`revalidate = 3600`).
Optional: add an **R2 bucket** binding `NEXT_INC_CACHE_R2_BUCKET` later for
more durable ISR cache across worker instances — see
[OpenNext Cloudflare caching](https://opennext.js.org/cloudflare/caching).
