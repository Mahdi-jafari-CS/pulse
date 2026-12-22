# syntax=docker/dockerfile:1.7
# Runs database migrations (and optionally the demo seed). Build from the repository root:
#   docker build -f packages/db/Dockerfile .

FROM node:24-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN npm install -g pnpm@11.9.0
WORKDIR /repo

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/queue/package.json packages/queue/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile --network-concurrency=8 --fetch-retries=6 --fetch-timeout=120000 --filter @pulse/db...
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/db packages/db
# migrate.js and seed.js are bundled with all their dependencies.
RUN pnpm --filter @pulse/db build

FROM node:24-alpine AS runner
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /repo/packages/db/dist ./dist
COPY --from=build --chown=node:node /repo/packages/db/drizzle ./drizzle
USER node
CMD ["node", "dist/migrate.js"]
