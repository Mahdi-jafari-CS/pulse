# syntax=docker/dockerfile:1.7
# Build from the repository root: docker build -f apps/worker/Dockerfile .

FROM node:26-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN npm install -g pnpm@11.9.0
WORKDIR /repo

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/queue/package.json packages/queue/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile --network-concurrency=8 --fetch-retries=6 --fetch-timeout=120000

FROM deps AS build
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/worker apps/worker
RUN pnpm --filter @pulse/worker build \
  # A self-contained folder with only the worker's production dependencies.
  && pnpm --filter @pulse/worker deploy --prod --legacy /out \
  && cp -r apps/worker/dist /out/dist

FROM node:26-alpine AS runner
ENV NODE_ENV=production METRICS_PORT=9464
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 9464
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -qO- http://127.0.0.1:9464/healthz || exit 1
CMD ["node", "--enable-source-maps", "--import", "./dist/telemetry.js", "dist/index.js"]
