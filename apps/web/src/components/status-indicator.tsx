import type { MonitorStatus, OverallStatus } from "@pulse/core";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const dotColor: Record<MonitorStatus, string> = {
  up: "bg-up",
  down: "bg-down",
  pending: "bg-muted-foreground/40",
  paused: "bg-muted-foreground/40",
};

export function StatusDot({ status, className }: { status: MonitorStatus; className?: string }) {
  return (
    <span className={cn("relative flex size-2.5", className)} aria-hidden>
      {(status === "up" || status === "down") && (
        <span
          className={cn("absolute inline-flex size-full rounded-full", dotColor[status])}
          style={{ animation: "pulse-ring 2s cubic-bezier(0.2, 0.6, 0.4, 1) infinite" }}
        />
      )}
      <span className={cn("relative inline-flex size-2.5 rounded-full", dotColor[status])} />
    </span>
  );
}

const labels: Record<MonitorStatus, string> = {
  up: "Up",
  down: "Down",
  pending: "Pending",
  paused: "Paused",
};
const variants = { up: "up", down: "down", pending: "muted", paused: "muted" } as const;

export function StatusBadge({ status }: { status: MonitorStatus }) {
  return (
    <Badge variant={variants[status]} data-status={status}>
      <StatusDot status={status} className="size-1.5 [&>span]:size-1.5" />
      {labels[status]}
    </Badge>
  );
}

export const overallCopy: Record<OverallStatus, { title: string; className: string }> = {
  operational: { title: "All systems operational", className: "bg-up text-white" },
  degraded: { title: "Some systems are having problems", className: "bg-degraded text-black" },
  outage: { title: "Major outage", className: "bg-down text-white" },
  maintenance: {
    title: "Scheduled maintenance in progress",
    className: "bg-maintenance text-white",
  },
  unknown: { title: "Waiting for the first checks", className: "bg-muted text-foreground" },
};
