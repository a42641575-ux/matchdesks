# Deploy MatchDesks on Render (Free Web Service)

## Why
Leave Vercel free serverless limits; run Next.js as a single long-running Node process on Render Free.

## One-time setup
1. Push these files to `main` (`render.yaml`, `scripts/render-build.mjs`, `scripts/start.mjs`).
2. Open https://dashboard.render.com → **New** → **Blueprint**
3. Connect `a42641575-ux/matchdesks` and apply the Blueprint (`matchdesks` web service, plan Free).
4. In the service → **Environment**, add the same secrets you use on Vercel:
   - `DATABASE_URL` (Neon pooled)
   - `DIRECT_URL` (Neon non-pooler; optional — build derives it)
   - `NEXT_PUBLIC_SITE_URL` = `https://matchdesks.com` (or the `*.onrender.com` URL while testing)
   - `ADMIN_SECRET`, `CRON_SECRET`
   - `GOOGLE_INDEXING_SERVICE_ACCOUNT` (full JSON string)
   - Brevo / IndexNow tokens if used
5. **Manual Deploy** → wait for live.

## Commands (from render.yaml)
- Build: `npm install --include=dev && node scripts/render-build.mjs`
- Start: `node scripts/start.mjs` (binds `0.0.0.0:$PORT`)

## After deploy
- Temporary URL looks like: `https://matchdesks.onrender.com`
- Point DNS / `NEXT_PUBLIC_SITE_URL` to that host for testing, then back to `matchdesks.com` when cut over.
- Free tier sleeps after idle → first request can take ~30–60s.
- Crons: Vercel cron will not run. Schedule external HTTP GETs to:
  - `/api/cron/expire-jobs`
  - `/api/cron/index-jobs`
  with header `Authorization: Bearer $CRON_SECRET`

## Optional Docker
`Dockerfile` is included if you prefer Docker runtime instead of native Node.
