import {
  ActivityIcon,
  ArrowRightIcon,
  BellRingIcon,
  ChartSplineIcon,
  GaugeIcon,
  GlobeIcon,
  LayersIcon,
  ServerCogIcon,
  ShieldCheckIcon,
} from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";

const features = [
  {
    icon: GaugeIcon,
    title: "HTTP and TCP checks",
    text: "Status codes, keyword matching, timeouts and retries with exponential backoff, from 20-second intervals.",
  },
  {
    icon: BellRingIcon,
    title: "Incidents and alerts",
    text: "Incidents open and resolve automatically. Signed webhooks and email alerts are retried until delivered.",
  },
  {
    icon: GlobeIcon,
    title: "Public status pages",
    text: "90-day uptime bars, live status, incident history and scheduled maintenance windows on your own URL.",
  },
  {
    icon: ChartSplineIcon,
    title: "Response-time charts",
    text: "Average and p95 latency over 24 hours, 7 days or 30 days, with uptime for every period.",
  },
  {
    icon: LayersIcon,
    title: "Scales horizontally",
    text: "Checks run as BullMQ jobs on Redis, so you add workers to check more monitors. No double alerts.",
  },
  {
    icon: ServerCogIcon,
    title: "Built to operate",
    text: "Prometheus metrics, OpenTelemetry traces, a Grafana dashboard and a Helm chart for Kubernetes.",
  },
];

const demoBars = [
  ...Array.from({ length: 58 }, () => "bg-up"),
  "bg-degraded",
  ...Array.from({ length: 13 }, () => "bg-up"),
  "bg-maintenance",
  ...Array.from({ length: 9 }, () => "bg-up"),
  "bg-down",
  ...Array.from({ length: 8 }, () => "bg-up"),
];

export default function HomePage() {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
        <Logo />
        <nav className="flex items-center gap-1">
          <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
            <Link href="/status/demo">Demo status page</Link>
          </Button>
          <ThemeToggle />
          <Button asChild size="sm">
            <Link href="/login">Sign in</Link>
          </Button>
        </nav>
      </header>

      <main className="flex-1">
        <section className="relative overflow-hidden">
          <div className="pointer-events-none absolute inset-x-0 -top-40 -z-10 flex justify-center">
            <div className="h-[28rem] w-[56rem] rounded-full bg-primary/15 blur-3xl" />
          </div>
          <div className="mx-auto flex max-w-6xl flex-col items-center px-4 pt-16 pb-20 text-center sm:px-6 sm:pt-24">
            <span className="mb-6 inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground shadow-xs">
              <ActivityIcon className="size-3.5 text-primary" />
              Open source uptime monitoring
            </span>
            <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
              Know it&apos;s down <span className="text-primary">before</span> your users do
            </h1>
            <p className="mt-6 max-w-2xl text-base text-pretty text-muted-foreground sm:text-lg">
              Pulse checks your websites, APIs and services around the clock, opens incidents when
              they fail, alerts your team and keeps customers informed with a public status page.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href="/login">
                  Open the dashboard <ArrowRightIcon />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/status/demo">See a live status page</Link>
              </Button>
            </div>

            <div className="mt-16 w-full max-w-3xl rounded-xl border bg-card p-5 text-left shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <ShieldCheckIcon className="size-4 text-up" /> Public API
                </div>
                <span className="text-sm text-muted-foreground">99.94% uptime</span>
              </div>
              <div className="flex h-9 gap-[3px]">
                {demoBars.map((color, i) => (
                  <span
                    key={i}
                    className={`flex-1 rounded-[2px] ${color} ${i < 50 ? "hidden sm:block" : ""}`}
                  />
                ))}
              </div>
              <div className="mt-2 flex justify-between text-xs text-muted-foreground">
                <span>90 days ago</span>
                <span>Today</span>
              </div>
            </div>
          </div>
        </section>

        <section className="border-t bg-muted/30">
          <div className="mx-auto grid max-w-6xl gap-4 px-4 py-20 sm:grid-cols-2 sm:px-6 lg:grid-cols-3">
            {features.map(({ icon: Icon, title, text }) => (
              <div key={title} className="rounded-xl border bg-card p-6 shadow-xs">
                <div className="mb-4 flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="size-4.5" />
                </div>
                <h2 className="font-medium">{title}</h2>
                <p className="mt-2 text-sm text-muted-foreground">{text}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:px-6">
          <span>© {new Date().getFullYear()} Pulse · MIT licensed</span>
          <a href="https://github.com/Mahdi-jafari-CS/pulse" className="hover:text-foreground">
            Source on GitHub
          </a>
        </div>
      </footer>
    </div>
  );
}
