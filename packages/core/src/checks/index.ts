import type { CheckOutcome, CheckResult, MonitorType } from "../types";
import { checkHttp } from "./http";
import { checkTcp } from "./tcp";

export { checkHttp, errorMessage, type HttpCheckOptions } from "./http";
export { checkTcp, type TcpCheckOptions } from "./tcp";

export interface MonitorTarget {
  type: MonitorType;
  url?: string | null;
  method?: string | null;
  expectedStatus?: string | null;
  keyword?: string | null;
  host?: string | null;
  port?: number | null;
  timeoutMs: number;
}

export function runCheck(monitor: MonitorTarget): Promise<CheckResult> {
  if (monitor.type === "http") {
    if (!monitor.url) throw new Error("HTTP monitor without URL");
    return checkHttp({
      url: monitor.url,
      method: (monitor.method ?? "GET") as "GET" | "HEAD" | "POST",
      expectedStatus: monitor.expectedStatus ?? "200-299",
      keyword: monitor.keyword,
      timeoutMs: monitor.timeoutMs,
    });
  }
  if (!monitor.host || !monitor.port) throw new Error("TCP monitor without host or port");
  return checkTcp({ host: monitor.host, port: monitor.port, timeoutMs: monitor.timeoutMs });
}

export interface RetryOptions {
  retries: number;
  /** Delay before the first retry; doubled on every further retry. */
  delayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs a check and retries it while it fails, so that one dropped packet
 * does not open an incident. Returns the last result and the attempt count.
 */
export async function withRetries(
  attempt: () => Promise<CheckResult>,
  options: RetryOptions,
): Promise<CheckOutcome> {
  const sleep = options.sleep ?? defaultSleep;
  const baseDelay = options.delayMs ?? 1000;
  let result = await attempt();
  let attempts = 1;
  while (result.status === "down" && attempts <= options.retries) {
    await sleep(baseDelay * 2 ** (attempts - 1));
    result = await attempt();
    attempts++;
  }
  return { ...result, attempts };
}

export function describeTarget(
  monitor: Pick<MonitorTarget, "type" | "url" | "host" | "port">,
): string {
  return monitor.type === "http" ? (monitor.url ?? "") : `${monitor.host}:${monitor.port}`;
}
