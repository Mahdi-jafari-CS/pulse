"use client";

import { maintenanceInputSchema } from "@pulse/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftIcon, CalendarClockIcon, ExternalLinkIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime, toDateTimeLocal } from "@/lib/utils";
import { useTRPC } from "@/trpc/client";
import { StatusPageForm } from "../status-page-form";

function windowState(startsAt: Date, endsAt: Date) {
  const now = Date.now();
  if (now < startsAt.getTime()) return { label: "Scheduled", variant: "maintenance" as const };
  if (now < endsAt.getTime()) return { label: "In progress", variant: "degraded" as const };
  return { label: "Completed", variant: "muted" as const };
}

export function StatusPageEditor({ id }: { id: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const router = useRouter();
  const page = useQuery(trpc.statusPages.byId.queryOptions({ id }));
  const invalidate = () => queryClient.invalidateQueries({ queryKey: trpc.statusPages.pathKey() });

  const update = useMutation(
    trpc.statusPages.update.mutationOptions({
      onSuccess: () => (toast.success("Status page saved"), invalidate()),
    }),
  );
  const remove = useMutation(
    trpc.statusPages.delete.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        router.push("/dashboard/status-pages");
      },
    }),
  );
  const addWindow = useMutation(
    trpc.statusPages.addMaintenance.mutationOptions({
      onSuccess: () => (toast.success("Maintenance scheduled"), invalidate()),
      onError: (e) => toast.error(e.message),
    }),
  );
  const deleteWindow = useMutation(
    trpc.statusPages.deleteMaintenance.mutationOptions({ onSuccess: () => invalidate() }),
  );

  const start = new Date(Date.now() + 24 * 3600_000);
  start.setMinutes(0, 0, 0);
  const [form, setForm] = useState({
    title: "",
    description: "",
    startsAt: toDateTimeLocal(start),
    endsAt: toDateTimeLocal(new Date(start.getTime() + 3600_000)),
  });
  const [windowError, setWindowError] = useState<string | null>(null);

  function schedule(event: FormEvent) {
    event.preventDefault();
    const parsed = maintenanceInputSchema.safeParse({
      statusPageId: id,
      title: form.title,
      description: form.description,
      startsAt: new Date(form.startsAt),
      endsAt: new Date(form.endsAt),
    });
    if (!parsed.success) {
      setWindowError(parsed.error.issues[0]?.message ?? "Invalid window");
      return;
    }
    setWindowError(null);
    addWindow.mutate(parsed.data, {
      onSuccess: () => setForm((f) => ({ ...f, title: "", description: "" })),
    });
  }

  if (page.error) return <p className="text-sm text-destructive">{page.error.message}</p>;
  const p = page.data;

  return (
    <div className="grid gap-6">
      <Link
        href="/dashboard/status-pages"
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" /> Status pages
      </Link>
      <PageHeader
        title={p?.title ?? "Status page"}
        description={p ? `/status/${p.slug}` : undefined}
        actions={
          p && (
            <>
              <Button asChild variant="outline">
                <Link href={`/status/${p.slug}`} target="_blank">
                  <ExternalLinkIcon /> View page
                </Link>
              </Button>
              <Button
                variant="outline"
                className="text-destructive"
                onClick={() => remove.mutate({ id })}
              >
                <Trash2Icon /> Delete
              </Button>
            </>
          )
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Settings</CardTitle>
          </CardHeader>
          <CardContent>
            {p ? (
              <StatusPageForm
                initial={{
                  title: p.title,
                  slug: p.slug,
                  description: p.description ?? "",
                  monitorIds: p.monitorIds,
                }}
                submitLabel="Save changes"
                pending={update.isPending}
                error={update.error?.message}
                onSubmit={(data) => update.mutate({ id, data })}
              />
            ) : (
              <Skeleton className="h-80" />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarClockIcon className="size-4" /> Maintenance windows
            </CardTitle>
            <CardDescription>
              Shown on the status page; outages inside a window are marked as maintenance.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            <form onSubmit={schedule} className="grid gap-3" data-testid="maintenance-form">
              <div className="grid gap-2">
                <Label htmlFor="mw-title">Title</Label>
                <Input
                  id="mw-title"
                  placeholder="Database upgrade"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="mw-description">Details (optional)</Label>
                <Input
                  id="mw-description"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="mw-start">Starts</Label>
                  <Input
                    id="mw-start"
                    type="datetime-local"
                    value={form.startsAt}
                    onChange={(e) => setForm({ ...form, startsAt: e.target.value })}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="mw-end">Ends</Label>
                  <Input
                    id="mw-end"
                    type="datetime-local"
                    value={form.endsAt}
                    onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
                  />
                </div>
              </div>
              {windowError && <p className="text-xs text-destructive">{windowError}</p>}
              <Button
                type="submit"
                variant="secondary"
                disabled={addWindow.isPending}
                className="w-fit"
              >
                Schedule maintenance
              </Button>
            </form>

            <ul className="grid gap-2">
              {p?.maintenance.map((w) => {
                const state = windowState(new Date(w.startsAt), new Date(w.endsAt));
                return (
                  <li
                    key={w.id}
                    className="flex items-start justify-between gap-3 rounded-lg border p-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{w.title}</span>
                        <Badge variant={state.variant}>{state.label}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatDateTime(w.startsAt)} → {formatDateTime(w.endsAt)}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${w.title}`}
                      onClick={() => deleteWindow.mutate({ id: w.id })}
                    >
                      <Trash2Icon />
                    </Button>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
