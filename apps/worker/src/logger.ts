import { trace } from "@opentelemetry/api";

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;
export type LogLevel = keyof typeof LEVELS;
export type Logger = Record<LogLevel, (message: string, fields?: Record<string, unknown>) => void>;

/** JSON lines logger that adds the active trace id, so logs and traces can be joined. */
export function createLogger(level: LogLevel = "info", base: Record<string, unknown> = {}): Logger {
  const min = LEVELS[level];
  const write = (lvl: LogLevel, message: string, fields: Record<string, unknown> = {}) => {
    if (LEVELS[lvl] < min) return;
    const span = trace.getActiveSpan()?.spanContext();
    const line = JSON.stringify({
      time: new Date().toISOString(),
      level: lvl,
      msg: message,
      ...base,
      ...(span ? { traceId: span.traceId, spanId: span.spanId } : {}),
      ...fields,
    });
    (lvl === "error" || lvl === "warn" ? process.stderr : process.stdout).write(`${line}\n`);
  };
  return {
    debug: (m, f) => write("debug", m, f),
    info: (m, f) => write("info", m, f),
    warn: (m, f) => write("warn", m, f),
    error: (m, f) => write("error", m, f),
  };
}

export const silentLogger: Logger = { debug() {}, info() {}, warn() {}, error() {} };
