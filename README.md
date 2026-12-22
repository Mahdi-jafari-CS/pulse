# Pulse

[![CI](https://github.com/Mahdi-jafari-CS/pulse/actions/workflows/ci.yml/badge.svg)](https://github.com/Mahdi-jafari-CS/pulse/actions/workflows/ci.yml)
[![E2E](https://github.com/Mahdi-jafari-CS/pulse/actions/workflows/e2e.yml/badge.svg)](https://github.com/Mahdi-jafari-CS/pulse/actions/workflows/e2e.yml)
[![Kubernetes](https://github.com/Mahdi-jafari-CS/pulse/actions/workflows/kubernetes.yml/badge.svg)](https://github.com/Mahdi-jafari-CS/pulse/actions/workflows/kubernetes.yml)
[![Docker](https://github.com/Mahdi-jafari-CS/pulse/actions/workflows/docker.yml/badge.svg)](https://github.com/Mahdi-jafari-CS/pulse/actions/workflows/docker.yml)
[![CodeQL](https://github.com/Mahdi-jafari-CS/pulse/actions/workflows/codeql.yml/badge.svg)](https://github.com/Mahdi-jafari-CS/pulse/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Pulse is a self-hosted uptime monitor. It checks HTTP and TCP services on a schedule, opens and resolves incidents on its own, sends signed webhook and email alerts, and publishes public status pages with 90-day uptime bars and maintenance windows.

The check workers pull jobs from a Redis queue, so you can run as many of them as you need. Pulse ships with OpenTelemetry tracing, Prometheus metrics, a ready-made Grafana dashboard, Docker images and a Helm chart.

![Dashboard](docs/screenshots/dashboard-dark.png)

## Features

- **HTTP and TCP monitors.** Choose the method, headers, body, accepted status codes (`200-299,301`), a keyword that must or must not appear, the timeout and the interval (20 seconds or longer).
- **Retries before failing.** A check is retried with exponential backoff before it counts as down, which filters out one-off blips.
- **Automatic incidents.** An incident opens when a monitor goes down and resolves when it recovers. A partial unique index in Postgres allows only one open incident per monitor, even with many workers.
- **Alerts.**
  - Webhooks are signed with HMAC-SHA256 (`x-pulse-signature: t=<ts>,sha256=<hex>`).
  - Email goes out through SMTP when it is configured.
  - Delivery goes through its own queue with 6 attempts and exponential backoff.
- **Dashboard.**
  - Uptime for 24h, 7d and 30d.
  - Response-time chart (average and p95) for 1h to 30d.
  - Incident timeline, recent checks, and a "check now" button.
  - Pause and resume.
- **Public status pages** at `/status/[slug]`, with an overall status, 90-day daily bars, current and upcoming maintenance windows, and recent incidents.
- **Sign-in with Auth.js.** Email and password, plus optional GitHub OAuth.
- **Polished UI.** Dark mode, responsive layouts, and accessible Radix primitives.
- **Type-safe API.** tRPC end to end, and every input is validated with zod.

| Status page                                      | Monitor detail                                         |
| ------------------------------------------------ | ------------------------------------------------------ |
| ![Status page](docs/screenshots/status-page.png) | ![Monitor detail](docs/screenshots/monitor-detail.png) |

| Light mode                                               | Mobile status page                                 |
| -------------------------------------------------------- | -------------------------------------------------- |
| ![Dashboard light](docs/screenshots/dashboard-light.png) | ![Mobile](docs/screenshots/status-page-mobile.png) |

## Architecture

```mermaid
flowchart LR
  user([Browser]) -->|tRPC + zod| web
  visitor([Status page visitor]) --> web

  subgraph Pulse
    web[apps/web<br/>Next.js App Router<br/>Auth.js, tRPC, /api/metrics]
    worker1[apps/worker #1<br/>BullMQ worker]
    worker2[apps/worker #N<br/>BullMQ worker]
    migrate[migrate job<br/>Drizzle migrations + seed]
  end

  web -->|upsert job schedulers| redis[(Redis<br/>BullMQ queues)]
  redis -->|check + alert jobs| worker1
  redis -->|check + alert jobs| worker2
  web --> pg[(PostgreSQL)]
  worker1 --> pg
  worker2 --> pg
  migrate --> pg

  worker1 -->|HTTP / TCP checks| targets([Monitored services])
  worker1 -->|signed webhooks, SMTP| alerts([Alert channels])

  web -. OTLP traces .-> otel[OTel Collector]
  worker1 -. OTLP traces .-> otel
  otel -.-> jaeger[Jaeger]
  prom[Prometheus] -. scrape /metrics .-> web
  prom -. scrape /metrics .-> worker1
  grafana[Grafana] -.-> prom
```

How a check runs:

1. **Scheduling.** Creating or editing a monitor in the UI calls a tRPC mutation. The mutation writes to Postgres and upserts a BullMQ **job scheduler** (`monitor:<id>`) that repeats at the monitor's interval. Pausing removes the scheduler, and "check now" adds a high-priority job.
2. **Running the check.** Any worker can pick up the job. The worker runs the check with retries, stores the result, and decides whether to open or resolve an incident. On a change, it puts alert jobs on a second queue.
3. **Recovering on start.** On startup every worker reconciles the schedulers with the database, so Redis can be flushed without losing schedules. A daily scheduler prunes checks older than the retention period.

| Path                   | What it is                                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`             | Next.js 16 (App Router), Tailwind CSS v4, shadcn-style Radix components, Recharts, Auth.js v5, tRPC v11 with TanStack Query |
| `apps/worker`          | BullMQ workers for checks and alerts, Prometheus metrics server, OpenTelemetry tracing                                      |
| `packages/core`        | Framework-free logic: check runners, uptime math, incident rules, zod schemas, webhook signing                              |
| `packages/db`          | Drizzle ORM schema, SQL migrations, queries, demo seed                                                                      |
| `packages/queue`       | Queue names, job options and scheduler helpers shared by web and worker                                                     |
| `deploy/helm/pulse`    | Helm chart                                                                                                                  |
| `deploy/observability` | Prometheus, OTel Collector and Grafana configuration                                                                        |
| `e2e`                  | Playwright tests and the screenshot script                                                                                  |

## Quick start

You need Docker with Compose v2.

```bash
docker compose up --build --wait
```

Open http://localhost:3000 and sign in with the demo account:

- Email: `demo@pulse.dev`
- Password: `pulse-demo`

The `migrate` service applies migrations and, on an empty database, seeds:

- 6 monitors, one of which fails on purpose for 2 minutes in every 10;
- 90 days of history;
- the public status page at http://localhost:3000/status/demo;
- maintenance windows;
- a webhook channel that posts to the app's own signature-checking endpoint.

The stack runs two workers by default. Change the number with `WORKER_REPLICAS=4 docker compose up -d`.

> Compose uses a placeholder `AUTH_SECRET` for local use. Set your own (`openssl rand -base64 32`) before you expose it anywhere.

### Local development

You need Node 24 and pnpm 11 (`corepack enable`).

```bash
pnpm install
cp .env.example .env              # then set AUTH_SECRET
docker compose -f docker-compose.dev.yml up -d   # Postgres :5433, Redis :6379, Mailpit :8025
pnpm db:migrate && pnpm db:seed
pnpm dev                          # web on :3000, worker with hot reload
```

| Command                        | What it does                                                                        |
| ------------------------------ | ----------------------------------------------------------------------------------- |
| `pnpm lint` / `pnpm typecheck` | ESLint (typescript-eslint strict) and `tsc` in every package, run through Turborepo |
| `pnpm test`                    | Vitest. Integration tests run when `DATABASE_URL` and `REDIS_URL` are set.          |
| `pnpm build`                   | Builds every app and package                                                        |
| `pnpm e2e`                     | Playwright against a running app (`E2E_BASE_URL`, default http://localhost:3000)    |
| `pnpm screenshots`             | Regenerates `docs/screenshots`                                                      |
| `pnpm db:generate`             | Generates a migration from schema changes                                           |

## Configuration

| Variable                                | Used by     | Default                      | Description                                                                  |
| --------------------------------------- | ----------- | ---------------------------- | ---------------------------------------------------------------------------- |
| `DATABASE_URL`                          | all         | –                            | PostgreSQL connection string                                                 |
| `REDIS_URL`                             | web, worker | –                            | Redis for the BullMQ queues                                                  |
| `AUTH_SECRET`                           | web         | –                            | Session signing secret (required)                                            |
| `PUBLIC_URL`                            | web, worker | `http://localhost:3000`      | Base URL used in alert links                                                 |
| `AUTH_GITHUB_ID` / `AUTH_GITHUB_SECRET` | web         | –                            | Turns on GitHub sign-in                                                      |
| `SHOW_DEMO_LOGIN`                       | web         | `true`                       | Prefills the demo credentials on the sign-in page; set `false` in production |
| `CHECK_CONCURRENCY`                     | worker      | `25`                         | Check jobs run at the same time by each worker                               |
| `ALERT_CONCURRENCY`                     | worker      | `5`                          | Alert deliveries run at the same time by each worker                         |
| `RETRY_DELAY_MS`                        | worker      | `2000`                       | Base delay for in-check retries                                              |
| `CHECK_RETENTION_DAYS`                  | worker      | `90`                         | Check history kept by the daily prune job                                    |
| `METRICS_PORT`                          | worker      | `9464`                       | Port for `/metrics`, `/healthz` and `/readyz`                                |
| `SMTP_URL` / `SMTP_FROM`                | worker      | –                            | Turns on email alerts                                                        |
| `OTEL_EXPORTER_OTLP_ENDPOINT`           | web, worker | –                            | Turns on OpenTelemetry tracing over OTLP/HTTP                                |
| `OTEL_SERVICE_NAME`                     | web, worker | `pulse-web` / `pulse-worker` | Service name on traces                                                       |

`.env.example` lists every variable with local defaults.

## Observability

**Tracing.** Set `OTEL_EXPORTER_OTLP_ENDPOINT` and both services export traces over OTLP/HTTP.

- **Web:** Next.js `instrumentation.ts` exports the spans Next.js creates for requests, rendering and fetch.
- **Worker:** `--import ./dist/telemetry.js` traces every `monitor.check` job along with its HTTP, undici and ioredis calls.
- **Distributed traces:** trace context is propagated over HTTP, so a check against Pulse's own web app shows the worker span and the Next.js request spans in one trace.
- **Logs:** every log line carries the active `traceId`.

**Metrics.** Both services expose Prometheus metrics:

| Metric                                                     | Source       | Type               |
| ---------------------------------------------------------- | ------------ | ------------------ |
| `pulse_check_duration_seconds{monitor,type,status}`        | worker       | histogram          |
| `pulse_checks_total{monitor,type,status}`                  | worker       | counter            |
| `pulse_check_retries_total{monitor,type}`                  | worker       | counter            |
| `pulse_monitor_up{monitor,type}`                           | worker       | gauge              |
| `pulse_alerts_total{channel,result}`                       | worker       | counter            |
| `pulse_open_incidents` / `pulse_web_open_incidents`        | worker / web | gauge              |
| `pulse_queue_jobs{queue,state}`                            | worker       | gauge              |
| `pulse_monitors{status}`                                   | web          | gauge              |
| `pulse_trpc_requests_total`, `pulse_trpc_duration_seconds` | web          | counter, histogram |

The worker serves them on `:9464/metrics` and the web app on `/api/metrics`.

**Observability stack.** The `observability` Compose profile starts an OpenTelemetry Collector, Jaeger, Prometheus and Grafana. Grafana comes with a provisioned dashboard: [deploy/observability/grafana/dashboards/pulse.json](deploy/observability/grafana/dashboards/pulse.json).

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318 \
  docker compose --profile observability up --build --wait
```

| UI                                                  | URL                    |
| --------------------------------------------------- | ---------------------- |
| Grafana (anonymous viewer, Pulse dashboard as home) | http://localhost:3001  |
| Prometheus                                          | http://localhost:9090  |
| Jaeger                                              | http://localhost:16686 |

Prometheus finds every worker replica through Docker DNS (the `worker` service name), so the dashboard includes workers you add.

## Deploy to Kubernetes

The Helm chart in [deploy/helm/pulse](deploy/helm/pulse) contains:

- **Web:** a Deployment and Service with startup, readiness and liveness probes.
- **Worker:** a Deployment with a **HorizontalPodAutoscaler** and a headless metrics Service.
- **Migrations:** a Job per release revision that applies pending migrations.
- **Configuration and secrets:** a ConfigMap and a Secret. The `AUTH_SECRET` is generated once and kept across upgrades.
- **Optional extras:** an Ingress and a Prometheus Operator `ServiceMonitor`.

Pods run as non-root with a read-only root filesystem and all capabilities dropped.

```bash
helm install pulse deploy/helm/pulse \
  --namespace pulse --create-namespace \
  --set image.tag=latest \
  --set secrets.databaseUrl='postgres://user:pass@db:5432/pulse' \
  --set secrets.redisUrl='redis://redis:6379' \
  --set publicUrl=https://status.example.com
```

- To keep credentials out of values, set `secrets.existingSecret` to a Secret you manage. It needs the keys `DATABASE_URL`, `REDIS_URL` and `AUTH_SECRET`.
- For a try-out cluster, `postgresql.enabled=true` and `redis.enabled=true` deploy single-instance Postgres and Redis inside the release, as [ci/kind-values.yaml](deploy/helm/pulse/ci/kind-values.yaml) does.
- `helm test pulse -n pulse` checks the web health endpoint and the worker metrics.

The [Kubernetes workflow](.github/workflows/kubernetes.yml) runs on every change. It:

1. builds the three images;
2. creates a **kind** cluster and loads the images into it;
3. installs the chart and waits for the migration Job;
4. runs `helm test`;
5. smoke-tests `/api/health`, the public status page, the tRPC auth guard, and the worker's check metrics.

## CI/CD

| Workflow                                       | What it does                                                                                                                                                                            |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [CI](.github/workflows/ci.yml)                 | Lint, typecheck and Prettier. Unit and integration tests against Postgres and Redis service containers. Turborepo build. `helm lint` plus kubeconform validation of the rendered chart. |
| [E2E](.github/workflows/e2e.yml)               | Starts the full stack with `docker compose up --wait` and runs Playwright. The HTML report is uploaded as an artifact.                                                                  |
| [Docker](.github/workflows/docker.yml)         | Builds the `pulse-web`, `pulse-worker` and `pulse-migrate` images with BuildKit cache, SBOM and provenance. Pushes to GHCR on `main` and on `v*` tags; pull requests only build.        |
| [Kubernetes](.github/workflows/kubernetes.yml) | Helm install on kind, then the smoke test                                                                                                                                               |
| [CodeQL](.github/workflows/codeql.yml)         | Code scanning for TypeScript on pushes, pull requests and a weekly run                                                                                                                  |
| [Dependabot](.github/dependabot.yml)           | Weekly grouped updates for npm, GitHub Actions and the Docker base images                                                                                                               |

The images are multi-stage builds that run as an unprivileged user. The web image is the Next.js standalone output, and the worker and migrate images are bundled with tsup, so no `node_modules` install happens at runtime.

## License

[MIT](LICENSE) © 2026 Mahdi Jafari
