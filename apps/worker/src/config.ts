import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  REDIS_URL: z.string().min(1, "REDIS_URL is required"),
  /** Public base URL of the web app, used for links in alerts. */
  PUBLIC_URL: z.string().default("http://localhost:3000"),
  CHECK_CONCURRENCY: z.coerce.number().int().min(1).max(500).default(25),
  ALERT_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(5),
  /** Delay before the first retry of a failed check; doubles on each retry. */
  RETRY_DELAY_MS: z.coerce.number().int().min(0).default(2000),
  METRICS_PORT: z.coerce.number().int().min(0).max(65535).default(9464),
  CHECK_RETENTION_DAYS: z.coerce.number().int().min(1).default(90),
  SMTP_URL: z.string().optional(),
  SMTP_FROM: z.string().default("Pulse <alerts@pulse.local>"),
  QUEUE_PREFIX: z.string().default("pulse"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid worker configuration: ${issues}`);
  }
  return result.data;
}
