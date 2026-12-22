import { Socket } from "node:net";
import type { CheckResult } from "../types";

export interface TcpCheckOptions {
  host: string;
  port: number;
  timeoutMs?: number;
}

export function checkTcp(options: TcpCheckOptions): Promise<CheckResult> {
  const timeoutMs = options.timeoutMs ?? 10000;
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);

  return new Promise((resolve) => {
    const socket = new Socket();
    let settled = false;
    const finish = (result: CheckResult) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };

    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish({ status: "up", responseTimeMs: elapsed() }));
    socket.once("timeout", () =>
      finish({
        status: "down",
        responseTimeMs: elapsed(),
        error: `Timed out after ${timeoutMs}ms`,
      }),
    );
    socket.once("error", (error: NodeJS.ErrnoException) =>
      finish({
        status: "down",
        responseTimeMs: elapsed(),
        error: error.code ? `${error.code}: ${error.message}` : error.message,
      }),
    );
    socket.connect(options.port, options.host.replace(/^\[|\]$/g, ""));
  });
}
