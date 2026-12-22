import {
  aggregateUptime,
  buildDailyBars,
  formatPercent,
  isWithin,
  overallStatus,
} from "@pulse/core";
import { getDb, getPublicStatusPage } from "@pulse/db";
import {
  CalendarClockIcon,
  CheckCircle2Icon,
  CircleAlertIcon,
  ClockIcon,
  TriangleAlertIcon,
  WrenchIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { AutoRefresh } from "@/components/auto-refresh";
import { IncidentTimeline } from "@/components/incident-timeline";
import { Logo } from "@/components/logo";
import { overallCopy, StatusBadge } from "@/components/status-indicator";
import { ThemeToggle } from "@/components/theme-toggle";
import { UptimeBars } from "@/components/uptime-bars";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn, formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

const loadPage = cache((slug: string) => getPublicStatusPage(getDb(), slug));

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const data = await loadPage((await params).slug);
  return data
    ? { title: `${data.page.title} status`, description: data.page.description ?? undefined }
    : { title: "Status page not found" };
}

export default async function PublicStatusPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await loadPage(slug);
  if (!data) notFound();

  const now = new Date();
  const windows = data.maintenance.map((w) => ({
    ...w,
    startsAt: new Date(w.startsAt),
    endsAt: new Date(w.endsAt),
  }));
  const active = windows.filter((w) => isWithin(w, now));
  const upcoming = windows.filter((w) => w.startsAt > now);
  const status = overallStatus(
    data.monitors.map((m) => m.status),
    { inMaintenance: active.length > 0 },
  );
  const headline = overallCopy[status];
  const HeadlineIcon = {
    operational: CheckCircle2Icon,
    degraded: TriangleAlertIcon,
    outage: CircleAlertIcon,
    maintenance: WrenchIcon,
    unknown: ClockIcon,
  }[status];

  return (
    <div className="min-h-svh bg-muted/30">
      <AutoRefresh seconds={60} />
      <header className="border-b bg-background">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4">
          <div>
            <h1 className="text-lg font-semibold tracking-tight" data-testid="status-title">
              {data.page.title}
            </h1>
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto grid max-w-3xl gap-6 px-4 py-8">
        {data.page.description && (
          <p className="text-sm text-muted-foreground">{data.page.description}</p>
        )}

        <div
          className={cn(
            "flex items-center gap-3 rounded-xl px-5 py-4 font-medium shadow-sm",
            headline.className,
          )}
          data-testid="overall-status"
          data-status={status}
        >
          <HeadlineIcon className="size-5" />
          {headline.title}
        </div>

        {[...active, ...upcoming].map((w) => (
          <Card
            key={w.id}
            className="gap-2 border-maintenance/40 bg-maintenance/5 py-4"
            data-testid="maintenance-notice"
          >
            <div className="flex flex-wrap items-center gap-2 px-5">
              <CalendarClockIcon className="size-4 text-maintenance" />
              <span className="font-medium">{w.title}</span>
              <Badge variant="maintenance">{isWithin(w, now) ? "In progress" : "Scheduled"}</Badge>
            </div>
            <p className="px-5 text-sm text-muted-foreground">
              {formatDateTime(w.startsAt)} → {formatDateTime(w.endsAt)}
              {w.description && ` · ${w.description}`}
            </p>
          </Card>
        ))}

        <Card className="gap-0 py-0">
          {data.monitors.length === 0 && (
            <p className="p-5 text-sm text-muted-foreground">No services on this page yet.</p>
          )}
          {data.monitors.map((monitor, index) => {
            const counts = data.daily.get(monitor.id) ?? [];
            const bars = buildDailyBars(counts, { days: 90, now, maintenance: windows });
            return (
              <div
                key={monitor.id}
                className={cn("grid gap-3 p-5", index > 0 && "border-t")}
                data-testid="status-monitor"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium">{monitor.name}</span>
                  <div className="flex items-center gap-3">
                    <span className="hidden text-sm text-muted-foreground tabular-nums sm:inline">
                      {formatPercent(aggregateUptime(counts))} uptime
                    </span>
                    <StatusBadge status={monitor.status} />
                  </div>
                </div>
                <UptimeBars bars={bars} />
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span className="hidden md:inline">90 days ago</span>
                  <span className="hidden sm:inline md:hidden">60 days ago</span>
                  <span className="sm:hidden">30 days ago</span>
                  <span>Today</span>
                </div>
              </div>
            );
          })}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Past incidents</CardTitle>
          </CardHeader>
          <CardContent>
            {data.incidents.length ? (
              <IncidentTimeline incidents={data.incidents} showMonitor />
            ) : (
              <p className="text-sm text-muted-foreground">No incidents in the last 14 days.</p>
            )}
          </CardContent>
        </Card>
      </main>

      <footer className="mx-auto flex max-w-3xl items-center justify-between px-4 pb-10 text-xs text-muted-foreground">
        <span>Updated {formatDateTime(now)} · refreshes every minute</span>
        <Link href="/" className="flex items-center gap-1.5 hover:text-foreground">
          Powered by <Logo className="text-xs [&>span]:size-5" />
        </Link>
      </footer>
    </div>
  );
}
