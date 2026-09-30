# syntax=docker/dockerfile:1
#
# @store/web — production image for Docker / VPS / any container host.
# Build from the REPO ROOT (the build needs the whole workspace):
#
#   docker build -f apps/web/Dockerfile -t store-web .
#   docker run --env-file .env.local -p 3000:3000 store-web
#
# NEXT_PUBLIC_* values and the storage vars used for the CSP are baked in at
# build time — pass them as --build-arg (docker-compose.yml does this from
# .env.local). Everything else is read at runtime from the container env.

ARG NODE_IMAGE=node:22-alpine

# ── 1. Prune the monorepo to this app + its workspace deps ──────────────────
FROM ${NODE_IMAGE} AS pruner
WORKDIR /repo
RUN npm install -g turbo@2.9.14
COPY . .
RUN turbo prune @store/web --docker

# ── 2. Install deps (cached on the lockfile) and build ──────────────────────
FROM ${NODE_IMAGE} AS builder
RUN apk add --no-cache libc6-compat
WORKDIR /repo
COPY --from=pruner /repo/out/json/ ./
RUN npm ci --no-audit --no-fund
COPY --from=pruner /repo/out/full/ ./

ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_STOREFRONT_URL
ARG NEXT_PUBLIC_STORE_TIME_ZONE
ARG NEXT_PUBLIC_STORE_CURRENCY
ARG NEXT_PUBLIC_STORE_CURRENCY_SYMBOL
ARG NEXT_PUBLIC_STORE_LOCALE
ARG NEXT_PUBLIC_STORE_COUNTRY
ARG AWS_S3_PUBLIC_URL_BASE
ARG AWS_S3_ENDPOINT
ARG AWS_S3_BUCKET
ARG AWS_S3_REGION
ARG CSP_EXTRA_MEDIA_HOSTS

# The build validates env like CI does but never needs a reachable database
# (pages fall back when Mongo is unavailable). These placeholders exist only
# in this discarded stage — never pass real secrets as build args. Point
# BUILD_MONGODB_URI at a reachable database to prerender with live data.
ARG BUILD_MONGODB_URI=mongodb://127.0.0.1:27017/build

ENV NEXT_OUTPUT=standalone \
	NEXT_TELEMETRY_DISABLED=1 \
	NODE_ENV=production
RUN AUTH_SECRET=docker-build-placeholder-not-used-at-runtime-0000 \
	MONGODB_URI="$BUILD_MONGODB_URI" \
	npx turbo run build --filter=@store/web

# ── 3. Minimal runtime: standalone server, non-root ─────────────────────────
FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production \
	NEXT_TELEMETRY_DISABLED=1 \
	PORT=3000 \
	HOSTNAME=0.0.0.0

RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs

COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/public ./apps/web/public

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
	CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

CMD ["node", "apps/web/server.js"]
