import { createServer, type Server } from "node:http";
import {
  createServer as createTcpServer,
  type AddressInfo,
  type Server as TcpServer,
} from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkHttp, checkTcp, describeTarget, withRetries } from "./index";

let http: Server;
let baseUrl: string;
let tcp: TcpServer;
let tcpPort: number;

beforeAll(async () => {
  http = createServer((req, res) => {
    if (req.url === "/ok") return res.end("all systems operational");
    if (req.url === "/error") {
      res.statusCode = 503;
      return res.end("maintenance");
    }
    if (req.url === "/slow") {
      setTimeout(() => res.end("late"), 500);
      return;
    }
    if (req.url === "/redirect") {
      res.statusCode = 302;
      res.setHeader("location", "/ok");
      return res.end();
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;

  tcp = createTcpServer((socket) => socket.end());
  await new Promise<void>((resolve) => tcp.listen(0, "127.0.0.1", resolve));
  tcpPort = (tcp.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((resolve) => http.close(resolve));
  await new Promise((resolve) => tcp.close(resolve));
});

describe("checkHttp", () => {
  it("is up for a matching status", async () => {
    const result = await checkHttp({ url: `${baseUrl}/ok` });
    expect(result).toMatchObject({ status: "up", statusCode: 200 });
    expect(result.responseTimeMs).toBeGreaterThanOrEqual(0);
  });

  it("follows redirects", async () => {
    expect(await checkHttp({ url: `${baseUrl}/redirect`, keyword: "operational" })).toMatchObject({
      status: "up",
      statusCode: 200,
    });
  });

  it("is down for an unexpected status", async () => {
    expect(await checkHttp({ url: `${baseUrl}/error` })).toMatchObject({
      status: "down",
      statusCode: 503,
      error: "Expected status 200-299, got 503",
    });
  });

  it("accepts custom expected status codes", async () => {
    expect(await checkHttp({ url: `${baseUrl}/error`, expectedStatus: "503" })).toMatchObject({
      status: "up",
    });
  });

  it("checks for a keyword", async () => {
    expect(await checkHttp({ url: `${baseUrl}/ok`, keyword: "operational" })).toMatchObject({
      status: "up",
    });
    expect(await checkHttp({ url: `${baseUrl}/ok`, keyword: "outage" })).toMatchObject({
      status: "down",
      error: 'Keyword "outage" not found in response',
    });
  });

  it("times out", async () => {
    expect(await checkHttp({ url: `${baseUrl}/slow`, timeoutMs: 100 })).toMatchObject({
      status: "down",
      error: "Timed out after 100ms",
    });
  });

  it("reports connection errors", async () => {
    const result = await checkHttp({ url: "http://127.0.0.1:1/", timeoutMs: 2000 });
    expect(result.status).toBe("down");
    expect(result.error).toMatch(/ECONNREFUSED|fetch failed/);
  });
});

describe("checkTcp", () => {
  it("is up when the port accepts connections", async () => {
    expect(await checkTcp({ host: "127.0.0.1", port: tcpPort })).toMatchObject({ status: "up" });
  });
  it("is down when the connection is refused", async () => {
    const result = await checkTcp({ host: "127.0.0.1", port: 1, timeoutMs: 2000 });
    expect(result.status).toBe("down");
    expect(result.error).toMatch(/ECONNREFUSED/);
  });
});

describe("withRetries", () => {
  const noSleep = async () => {};

  it("does not retry a passing check", async () => {
    let calls = 0;
    const outcome = await withRetries(
      async () => {
        calls++;
        return { status: "up", responseTimeMs: 10 };
      },
      { retries: 3, sleep: noSleep },
    );
    expect(outcome).toMatchObject({ status: "up", attempts: 1 });
    expect(calls).toBe(1);
  });

  it("retries until the check passes", async () => {
    const results = ["down", "down", "up"] as const;
    let i = 0;
    const outcome = await withRetries(async () => ({ status: results[i++]!, responseTimeMs: 1 }), {
      retries: 3,
      sleep: noSleep,
    });
    expect(outcome).toMatchObject({ status: "up", attempts: 3 });
  });

  it("gives up after the configured retries with exponential backoff", async () => {
    const delays: number[] = [];
    const outcome = await withRetries(async () => ({ status: "down", responseTimeMs: 1 }), {
      retries: 2,
      delayMs: 100,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });
    expect(outcome).toMatchObject({ status: "down", attempts: 3 });
    expect(delays).toEqual([100, 200]);
  });
});

describe("describeTarget", () => {
  it("describes both monitor types", () => {
    expect(describeTarget({ type: "http", url: "https://a.b" })).toBe("https://a.b");
    expect(describeTarget({ type: "tcp", host: "db", port: 5432 })).toBe("db:5432");
  });
});
