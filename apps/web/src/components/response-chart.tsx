"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMs } from "@/lib/utils";

export interface ChartPoint {
  time: Date;
  avg: number | null;
  p95: number | null;
}

function tickFormatter(range: string) {
  const options: Intl.DateTimeFormatOptions =
    range === "24h" ? { hour: "2-digit", minute: "2-digit" } : { month: "short", day: "numeric" };
  const format = new Intl.DateTimeFormat("en", options);
  return (value: number) => format.format(new Date(value));
}

export function ResponseChart({ data, range }: { data: ChartPoint[]; range: string }) {
  const points = data.map((p) => ({ time: new Date(p.time).getTime(), avg: p.avg, p95: p.p95 }));
  if (points.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
        No checks in this period yet
      </div>
    );
  }
  return (
    <div className="h-64 w-full" data-testid="response-chart">
      <ResponsiveContainer>
        <AreaChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="fill-avg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="var(--color-chart-1)" stopOpacity={0.35} />
              <stop offset="95%" stopColor="var(--color-chart-1)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--color-border)" />
          <XAxis
            dataKey="time"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            tickFormatter={tickFormatter(range)}
            tickLine={false}
            axisLine={false}
            minTickGap={40}
            fontSize={11}
            stroke="var(--color-muted-foreground)"
          />
          <YAxis
            width={52}
            tickLine={false}
            axisLine={false}
            fontSize={11}
            stroke="var(--color-muted-foreground)"
            tickFormatter={(v: number) => formatMs(v)}
          />
          <Tooltip
            cursor={{ stroke: "var(--color-border)" }}
            contentStyle={{
              background: "var(--color-popover)",
              border: "1px solid var(--color-border)",
              borderRadius: 8,
              fontSize: 12,
            }}
            labelFormatter={(v) => new Date(Number(v)).toLocaleString()}
            formatter={(value, name) => [
              formatMs(Number(value)),
              name === "avg" ? "Average" : "p95",
            ]}
          />
          <Area
            type="monotone"
            dataKey="p95"
            stroke="var(--color-chart-2)"
            strokeDasharray="4 3"
            fill="none"
            strokeWidth={1.5}
            connectNulls
          />
          <Area
            type="monotone"
            dataKey="avg"
            stroke="var(--color-chart-1)"
            fill="url(#fill-avg)"
            strokeWidth={2}
            connectNulls
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
