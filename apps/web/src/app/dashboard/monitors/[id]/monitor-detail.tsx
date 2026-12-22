"use client";

import { formatPercent } from "@pulse/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftIcon,
  MoreHorizontalIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  RefreshCwIcon,
  Trash2Icon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { IncidentTimeline } from "@/components/incident-timeline";
import { PageHeader } from "@/components/page-header";
import { ResponseChart } from "@/components/response-chart";
import { StatusBadge } from "@/components/status-indicator";
import { UptimeBars } from "@/components/uptime-bars";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDateTime, formatMs, timeAgo } from "@/lib/utils";
import { useTRPC } from "@/trpc/client";

type Range = "24h" | "7d" | "30d";

export function MonitorDetail({ id }: { id: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [range, setRange] = useState<Range>("24h");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const monitor = useQuery({ ...trpc.monitors.byId.queryOptions({ id }), refetchInterval: 10_000 });
  const series = useQuery({
    ...trpc.monitors.series.queryOptions({ id, range }),
    refetchInterval: 30_000,
  });
  const daily = useQuery(trpc.monitors.daily.queryOptions({ id }));
  const incidents = useQuery({
    ...trpc.monitors.incidents.queryOptions({ id }),
    refetchInterval: 15_000,
  });
  const checks = useQuery({
    ...trpc.monitors.checks.queryOptions({ id, limit: 15 }),
    refetchInterval: 10_000,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: trpc.monitors.pathKey() });
  const checkNow = useMutation(
    trpc.monitors.checkNow.mutationOptions({
      onSuccess: () => {
        toast.success("Check queued");
        setTimeout(refresh, 2500);
      },
      onError: (e) => toast.error(e.message),
    }),
  );
  const setPaused = useMutation(
    trpc.monitors.setPaused.mutationOptions({
      onSuccess: (m) => {
        toast.success(m.paused ? "Monitor paused" : "Monitor resumed");
        void refresh();
      },
    }),
  );
  const remove = useMutation(
    trpc.monitors.delete.mutationOptions({
      onSuccess: async () => {
        await refresh();
        toast.success("Monitor deleted");
        router.push("/dashboard");
      },
    }),
  );

  if (monitor.error) {
    return (
      <div className="grid gap-4">
        <p className="text-sm text-destructive">{monitor.error.message}</p>
        <Button asChild variant="outline" className="w-fit">
          <Link href="/dashboard">Back to monitors</Link>
        </Button>
      </div>
    );
  }

  const m = monitor.data;

  return (
    <div className="grid gap-6">
      <Link
        href="/dashboard"
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" /> Monitors
      </Link>

      {m ? (
        <PageHeader
          title={
            <span className="flex items-center gap-3">
              {m.name} <StatusBadge status={m.status} />
            </span>
          }
          description={
            <span className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="uppercase">
                {m.type}
              </Badge>
              <span className="break-all">{m.target}</span>
              <span>
                · every {m.intervalSeconds}s · checked {timeAgo(m.lastCheckedAt)}
              </span>
            </span>
          }
          actions={
            <>
              <Button
                variant="outline"
                onClick={() => checkNow.mutate({ id })}
                disabled={m.paused || checkNow.isPending}
              >
                <RefreshCwIcon className={checkNow.isPending ? "animate-spin" : ""} /> Check now
              </Button>
              <Button variant="outline" onClick={() => setPaused.mutate({ id, paused: !m.paused })}>
                {m.paused ? <PlayIcon /> : <PauseIcon />} {m.paused ? "Resume" : "Pause"}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label="More actions">
                    <MoreHorizontalIcon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem asChild>
                    <Link href={`/dashboard/monitors/${id}/edit`}>
                      <PencilIcon /> Edit
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
                    <Trash2Icon className="text-destructive" /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          }
        />
      ) : (
        <Skeleton className="h-14" />
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Uptime 24h", value: formatPercent(m?.stats.uptime24h ?? null, 3) },
          { label: "Uptime 7d", value: formatPercent(m?.stats.uptime7d ?? null, 3) },
          { label: "Uptime 30d", value: formatPercent(m?.stats.uptime30d ?? null, 3) },
          { label: "Avg response 24h", value: formatMs(m?.stats.avgResponse24h) },
        ].map((stat) => (
          <Card key={stat.label} className="gap-2 py-4">
            <div className="px-4 text-sm text-muted-foreground">{stat.label}</div>
            <div className="px-4 text-2xl font-semibold tabular-nums" data-testid="stat-value">
              {m ? stat.value : <Skeleton className="h-8 w-24" />}
            </div>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="flex-row items-start justify-between gap-4">
          <div className="space-y-1.5">
            <CardTitle>Response time</CardTitle>
            <CardDescription>Average and 95th percentile of successful checks</CardDescription>
          </div>
          <Tabs value={range} onValueChange={(v) => setRange(v as Range)}>
            <TabsList>
              <TabsTrigger value="24h">24h</TabsTrigger>
              <TabsTrigger value="7d">7d</TabsTrigger>
              <TabsTrigger value="30d">30d</TabsTrigger>
            </TabsList>
          </Tabs>
        </CardHeader>
        <CardContent>
          {series.data ? (
            <ResponseChart data={series.data} range={range} />
          ) : (
            <Skeleton className="h-64" />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Last 90 days</CardTitle>
        </CardHeader>
        <CardContent>
          {daily.data ? <UptimeBars bars={daily.data} /> : <Skeleton className="h-8" />}
          <div className="mt-2 flex justify-between text-xs text-muted-foreground">
            <span>90 days ago</span>
            <span>Today</span>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Incidents</CardTitle>
            <CardDescription>
              Opened after retries fail, resolved by the next passing check
            </CardDescription>
          </CardHeader>
          <CardContent>
            {incidents.data?.length ? (
              <IncidentTimeline incidents={incidents.data} />
            ) : incidents.data ? (
              <p className="text-sm text-muted-foreground">No incidents. Nice.</p>
            ) : (
              <Skeleton className="h-24" />
            )}
          </CardContent>
        </Card>

        <Card className="pb-0">
          <CardHeader>
            <CardTitle>Recent checks</CardTitle>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Time</TableHead>
                <TableHead>Result</TableHead>
                <TableHead className="text-right">Response</TableHead>
                <TableHead className="pr-5">Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {checks.data?.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="pl-5 text-muted-foreground">
                    {formatDateTime(c.checkedAt)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={c.status === "up" ? "up" : "down"}>
                      {c.status === "up" ? "Up" : "Down"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMs(c.responseTimeMs)}
                  </TableCell>
                  <TableCell
                    className="max-w-[14rem] truncate pr-5 text-xs text-muted-foreground"
                    title={c.error ?? undefined}
                  >
                    {c.error ?? (c.statusCode ? `HTTP ${c.statusCode}` : "Connected")}
                    {c.attempts > 1 && ` · ${c.attempts} attempts`}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </div>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {m?.name}?</DialogTitle>
            <DialogDescription>
              Its checks, incidents and status page entries are deleted too. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button
              variant="destructive"
              onClick={() => remove.mutate({ id })}
              disabled={remove.isPending}
            >
              Delete monitor
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
