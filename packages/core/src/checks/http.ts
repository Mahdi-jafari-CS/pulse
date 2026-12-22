import { parseStatusExpression } from "../status-codes";
import type { CheckResult } from "../types";

export interface HttpCheckOptions {
  url: string;
  method?: "GET" | "HEAD" | "POST";
  expectedStatus?: string;
  keyword?: string | null;
  timeoutMs?: number;
  userAgent?: string;
}

const MAX_BODY_BYTES = 1024 * 1024;

async function readBody(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    text += decoder.decode(value, { stream: true });
    if (received >= MAX_BODY_BYTES) {
      await reader.cancel();
      break;
    }
  }
  return text + decoder.decode();
}

export function errorMessage(error: unknown, timeoutMs: number): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return `Timed out after ${timeoutMs}ms`;
    }
    const cause = (error as Error & { cause?: { code?: string; message?: string } }).cause;
    if (cause?.code) return `${cause.code}${cause.message ? `: ${cause.message}` : ""}`;
    return error.message;
  }
  return String(error);
}

export async function checkHttp(options: HttpCheckOptions): Promise<CheckResult> {
  const timeoutMs = options.timeoutMs ?? 10000;
  const matches = parseStatusExpression(options.expectedStatus ?? "200-299");
  const method = options.method ?? "GET";
  const started = performance.now();

  try {
    const response = await fetch(options.url, {
      method,
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "user-agent":
          options.userAgent ?? "PulseMonitor/1.0 (+https://github.com/Mahdi-jafari-CS/pulse)",
        accept: "*/*",
      },
    });
    const needsBody = Boolean(options.keyword) && method !== "HEAD";
    const body = needsBody ? await readBody(response) : "";
    if (!needsBody) await response.body?.cancel();
    const responseTimeMs = Math.round(performance.now() - started);

    if (!matches(response.status)) {
      return {
        status: "down",
        responseTimeMs,
        statusCode: response.status,
        error: `Expected status ${options.expectedStatus ?? "200-299"}, got ${response.status}`,
      };
    }
    if (needsBody && options.keyword && !body.includes(options.keyword)) {
      return {
        status: "down",
        responseTimeMs,
        statusCode: response.status,
        error: `Keyword "${options.keyword}" not found in response`,
      };
    }
    return { status: "up", responseTimeMs, statusCode: response.status };
  } catch (error) {
    return {
      status: "down",
      responseTimeMs: Math.round(performance.now() - started),
      error: errorMessage(error, timeoutMs),
    };
  }
}
