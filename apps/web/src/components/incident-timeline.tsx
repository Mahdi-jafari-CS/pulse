import { formatDuration } from "@pulse/core";
import { CheckCircle2Icon, CircleAlertIcon } from "lucide-react";
import Link from "next/link";
import { cn, formatDateTime } from "@/lib/utils";

export interface TimelineIncident {
  id: string;
  monitorId?: string;
  monitorName?: string;
  cause: string;
  startedAt: Date | string;
  resolvedAt: Date | string | null;
}

export function IncidentTimeline({
  incidents,
  showMonitor = false,
  linkMonitors = false,
}: {
  incidents: TimelineIncident[];
  showMonitor?: boolean;
  linkMonitors?: boolean;
}) {
  return (
    <ol className="relative grid gap-5 border-l pl-6" data-testid="incident-timeline">
      {incidents.map((incident) => {
        const open = !incident.resolvedAt;
        const end = incident.resolvedAt ? new Date(incident.resolvedAt) : new Date();
        const duration = formatDuration(end.getTime() - new Date(incident.startedAt).getTime());
        return (
          <li key={incident.id} className="relative" data-state={open ? "open" : "resolved"}>
            <span
              className={cn(
                "absolute top-0.5 -left-[33px] flex size-5 items-center justify-center rounded-full bg-background ring-4 ring-background",
                open ? "text-down" : "text-up",
              )}
            >
              {open ? (
                <CircleAlertIcon className="size-5" />
              ) : (
                <CheckCircle2Icon className="size-5" />
              )}
            </span>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              {showMonitor &&
                (linkMonitors && incident.monitorId ? (
                  <Link
                    href={`/dashboard/monitors/${incident.monitorId}`}
                    className="font-medium hover:underline"
                  >
                    {incident.monitorName}
                  </Link>
                ) : (
                  <span className="font-medium">{incident.monitorName}</span>
                ))}
              <span
                className={cn("text-sm font-medium", open ? "text-down" : "text-muted-foreground")}
              >
                {open ? `Ongoing for ${duration}` : `Resolved after ${duration}`}
              </span>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{incident.cause}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {formatDateTime(incident.startedAt)}
              {incident.resolvedAt && ` → ${formatDateTime(incident.resolvedAt)}`}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
