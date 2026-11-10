# syntax=docker/dockerfile:1.7
# Multi-stage build for Next.js standalone output. Final image is ~150MB
# and runs as a non-root user.

ARG NODE_VERSION=22.19.0
FROM node:${NODE_VERSION}-alpine AS base
RUN apk add --no-cache libc6-compat
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app


# ---------- deps: install production deps only for the runner ----------
FROM base AS deps
COPY package.json package-lock.json* ./
RUN npm ci


# ---------- builder: full install + next build ----------
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# These can be overridden at build time but defaults keep CI builds working.
ENV NODE_ENV=production
RUN npm run build


# ---------- runner: minimal image to serve ----------
FROM base AS runner
ENV NODE_ENV=production
ENV PORT=3000
# Bind dual-stack so BusyBox wget's localhost lookup (which prefers ::1
# on alpine) reaches the server. Linux maps IPv4 traffic onto the IPv6
# socket automatically.
ENV HOSTNAME=::

RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 --ingroup nodejs nextjs

# Standalone bundle plus the static assets and public/ folder.
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

USER nextjs

EXPOSE 3000

# server.js is emitted by Next when output: "standalone".
CMD ["node", "server.js"]
