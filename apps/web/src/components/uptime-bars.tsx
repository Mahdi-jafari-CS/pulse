"use client";

import { formatPercent, type DailyBar } from "@pulse/core";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const barColor: Record<DailyBar["status"], string> = {
  up: "bg-up",
  degraded: "bg-degraded",
  down: "bg-down",
  maintenance: "bg-maintenance",
  nodata: "bg-nodata",
};

const statusText: Record<DailyBar["status"], string> = {
  up: "Operational",
  degraded: "Degraded",
  down: "Outage",
  maintenance: "Maintenance",
  nodata: "No data",
};

function formatDay(date: string) {
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/** One bar per day; recent days only on small screens so bars stay tappable. */
export function UptimeBars({ bars, className }: { bars: DailyBar[]; className?: string }) {
  return (
    <div className={cn("flex h-8 items-stretch gap-[2px]", className)} data-testid="uptime-bars">
      {bars.map((bar, index) => (
        <Tooltip key={bar.date}>
          <TooltipTrigger asChild>
            <span
              data-status={bar.status}
              className={cn(
                "flex-1 rounded-[2px] transition-opacity hover:opacity-70",
                barColor[bar.status],
                index < bars.length - 30 && "hidden sm:block",
                index < bars.length - 60 && "sm:hidden md:block",
              )}
            />
          </TooltipTrigger>
          <TooltipContent>
            <div className="font-medium">{formatDay(bar.date)}</div>
            <div className="text-muted-foreground">
              {statusText[bar.status]}
              {bar.uptime !== null && ` · ${formatPercent(bar.uptime)} uptime`}
            </div>
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}
