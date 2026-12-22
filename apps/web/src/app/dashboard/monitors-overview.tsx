"use client";

import { formatPercent } from "@pulse/core";
import { useQuery } from "@tanstack/react-query";
import {
  ActivityIcon,
  ArrowUpRightIcon,
  GaugeIcon,
  PlusIcon,
  SirenIcon,
  TimerIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { StatusBadge, StatusDot } from "@/components/status-indicator";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn, formatMs, timeAgo } from "@/lib/utils";
import { useTRPC } from "@/trpc/client";

function StatCard({
  label,
  value,
  icon,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  icon: ReactNode;
  hint?: string;
  tone?: "up" | "down";
}) {
  return (
    <Card className="gap-3 py-4">
      <div className="flex items-center justify-between px-4 text-sm text-muted-foreground [&_svg]:size-4">
        {label}
        {icon}
      </div>
      <div
        className={cn(
          "px-4 text-2xl font-semibold tabular-nums",
          tone === "down" && "text-down",
          tone === "up" && "text-up",
        )}
      >
        {value}
      </div>
      {hint && <div className="px-4 text-xs text-muted-foreground">{hint}</div>}
    </Card>
  );
}

function uptimeClass(value: number | null | undefined) {
  if (value === null || value === undefined) return "text-muted-foreground";
  if (value >= 0.999) return "text-up";
  if (value >= 0.95) return "text-amber-600 dark:text-degraded";
  return "text-down";
}

export function MonitorsOverview() {
  const trpc = useTRPC();
  const router = useRouter();
  const overview = useQuery({ ...trpc.monitors.overview.queryOptions(), refetchInterval: 15_000 });
  const monitors = useQuery({ ...trpc.monitors.list.queryOptions(), refetchInterval: 15_000 });
  const o = overview.data;

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Monitors"
        description="Live status of everything you watch. Refreshes every 15 seconds."
        actions={
          <Button asChild>
            <Link href="/dashboard/monitors/new">
              <PlusIcon /> New monitor
            </Link>
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {o ? (
          <>
            <StatCard
              label="Monitors up"
              icon={<GaugeIcon />}
              value={`${o.up}/${o.total}`}
              hint={
                o.paused ? `${o.paused} paused` : o.pending ? `${o.pending} pending` : "All active"
              }
            />
            <StatCard
              label="Open incidents"
              icon={<SirenIcon />}
              value={o.openIncidents}
              tone={o.openIncidents > 0 ? "down" : undefined}
              hint={o.down ? `${o.down} monitor${o.down === 1 ? "" : "s"} down` : "Nothing is down"}
            />
            <StatCard
              label="Uptime (24h)"
              icon={<ActivityIcon />}
              value={formatPercent(o.uptime24h)}
              hint="Average across monitors"
            />
            <StatCard
              label="Avg response (24h)"
              icon={<TimerIcon />}
              value={formatMs(o.avgResponse24h)}
              hint="Successful checks"
            />
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[106px] rounded-xl" />)
        )}
      </div>

      {monitors.data && monitors.data.length === 0 ? (
        <EmptyState
          icon={<GaugeIcon />}
          title="No monitors yet"
          description="Add a URL or a TCP port and Pulse starts checking it right away."
          action={
            <Button asChild>
              <Link href="/dashboard/monitors/new">
                <PlusIcon /> Create your first monitor
              </Link>
            </Button>
          }
        />
      ) : (
        <Card className="gap-0 py-0">
          <Table data-testid="monitors-table">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Monitor</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden text-right md:table-cell">24h</TableHead>
                <TableHead className="hidden text-right md:table-cell">7d</TableHead>
                <TableHead className="text-right">30d</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Response</TableHead>
                <TableHead className="hidden pr-5 text-right lg:table-cell">Checked</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {monitors.data
                ? monitors.data.map((m) => (
                    <TableRow
                      key={m.id}
                      className="cursor-pointer"
                      data-testid="monitor-row"
                      onClick={() => router.push(`/dashboard/monitors/${m.id}`)}
                    >
                      <TableCell className="max-w-[16rem] pl-5">
                        <div className="flex items-center gap-3">
                          <StatusDot status={m.status} />
                          <div className="min-w-0">
                            <Link
                              href={`/dashboard/monitors/${m.id}`}
                              className="block truncate font-medium hover:underline"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {m.name}
                            </Link>
                            <div className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                              <Badge variant="outline" className="px-1 py-0 text-[10px] uppercase">
                                {m.type}
                              </Badge>
                              <span className="truncate">{m.target}</span>
                            </div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={m.status} />
                      </TableCell>
                      <TableCell
                        className={cn(
                          "hidden text-right tabular-nums md:table-cell",
                          uptimeClass(m.uptime24h),
                        )}
                      >
                        {formatPercent(m.uptime24h ?? null)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "hidden text-right tabular-nums md:table-cell",
                          uptimeClass(m.uptime7d),
                        )}
                      >
                        {formatPercent(m.uptime7d ?? null)}
                      </TableCell>
                      <TableCell
                        className={cn("text-right tabular-nums", uptimeClass(m.uptime30d))}
                      >
                        {formatPercent(m.uptime30d ?? null)}
                      </TableCell>
                      <TableCell className="hidden text-right tabular-nums sm:table-cell">
                        {formatMs(m.lastResponseTimeMs)}
                      </TableCell>
                      <TableCell className="hidden pr-5 text-right text-muted-foreground lg:table-cell">
                        {timeAgo(m.lastCheckedAt)}
                      </TableCell>
                    </TableRow>
                  ))
                : Array.from({ length: 4 }, (_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={7} className="px-5">
                        <Skeleton className="h-8" />
                      </TableCell>
                    </TableRow>
                  ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        Share uptime publicly with a{" "}
        <Link
          href="/dashboard/status-pages"
          className="inline-flex items-center gap-0.5 font-medium text-foreground hover:underline"
        >
          status page <ArrowUpRightIcon className="size-3" />
        </Link>
      </p>
    </div>
  );
}
