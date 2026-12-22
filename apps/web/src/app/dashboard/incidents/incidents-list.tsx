"use client";

import { useQuery } from "@tanstack/react-query";
import { SirenIcon } from "lucide-react";
import { useState } from "react";
import { IncidentTimeline } from "@/components/incident-timeline";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTRPC } from "@/trpc/client";

type Filter = "all" | "open" | "resolved";

export function IncidentsList() {
  const trpc = useTRPC();
  const [status, setStatus] = useState<Filter>("all");
  const { data } = useQuery({
    ...trpc.incidents.list.queryOptions({ status, limit: 100 }),
    refetchInterval: 15_000,
  });

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Incidents"
        description="Every outage across your monitors, newest first."
        actions={
          <Tabs value={status} onValueChange={(v) => setStatus(v as Filter)}>
            <TabsList>
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="open">Open</TabsTrigger>
              <TabsTrigger value="resolved">Resolved</TabsTrigger>
            </TabsList>
          </Tabs>
        }
      />
      {!data ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : data.length === 0 ? (
        <EmptyState
          icon={<SirenIcon />}
          title={status === "open" ? "No open incidents" : "No incidents"}
          description="When a monitor fails all its retries, an incident shows up here and your alert channels are notified."
        />
      ) : (
        <Card>
          <CardContent className="py-2">
            <IncidentTimeline incidents={data} showMonitor linkMonitors />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
