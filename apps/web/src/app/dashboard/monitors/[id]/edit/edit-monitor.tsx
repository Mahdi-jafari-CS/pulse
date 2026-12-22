"use client";

import { useQuery } from "@tanstack/react-query";
import { MonitorForm, emptyMonitor, type MonitorFormValues } from "@/components/monitor-form";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { useTRPC } from "@/trpc/client";

export function EditMonitor({ id }: { id: string }) {
  const trpc = useTRPC();
  const { data, error } = useQuery(trpc.monitors.byId.queryOptions({ id }));

  if (error) return <p className="text-sm text-destructive">{error.message}</p>;
  if (!data) return <Skeleton className="mx-auto h-[600px] max-w-3xl rounded-xl" />;

  const initial: MonitorFormValues = {
    ...emptyMonitor,
    type: data.type,
    name: data.name,
    url: data.url ?? emptyMonitor.url,
    method: (data.method as MonitorFormValues["method"]) ?? "GET",
    expectedStatus: data.expectedStatus,
    keyword: data.keyword ?? "",
    host: data.host ?? "",
    port: data.port ? String(data.port) : "",
    intervalSeconds: String(data.intervalSeconds),
    timeoutMs: String(data.timeoutMs),
    retries: String(data.retries),
    paused: data.paused,
  };

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <PageHeader
        title={`Edit ${data.name}`}
        description="Changes apply to the next scheduled check."
      />
      <MonitorForm monitorId={id} initial={initial} />
    </div>
  );
}
