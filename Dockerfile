# Optional container deploy for Render (Native Node + render.yaml is preferred on Free).
# Use: New → Web Service → Deploy an existing image from registry, or Docker runtime.
FROM node:20.18-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY scripts/ensure-direct-url.mjs scripts/with-direct-url.mjs ./scripts/
RUN npm ci

FROM node:20.18-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Build-time placeholders; real URLs are injected at runtime on Render.
ENV NEXT_TELEMETRY_DISABLED=1
ARG DATABASE_URL
ARG DIRECT_URL
ENV DATABASE_URL=${DATABASE_URL}
ENV DIRECT_URL=${DIRECT_URL}
RUN node scripts/render-build.mjs

FROM node:20.18-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
RUN addgroup -S nodejs && adduser -S nextjs -G nodejs
COPY --from=builder /app/package.json ./
COPY --from=builder /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/scripts ./scripts
USER nextjs
EXPOSE 3000
CMD ["node", "scripts/start.mjs"]
