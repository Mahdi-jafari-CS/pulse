"use client";

import { slugSchema } from "@pulse/core";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { StatusDot } from "@/components/status-indicator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useTRPC } from "@/trpc/client";

export interface StatusPageValues {
  title: string;
  slug: string;
  description: string;
  monitorIds: string[];
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function StatusPageForm({
  initial,
  submitLabel,
  pending,
  error,
  onSubmit,
}: {
  initial: StatusPageValues;
  submitLabel: string;
  pending: boolean;
  error?: string | null;
  onSubmit: (values: StatusPageValues) => void;
}) {
  const trpc = useTRPC();
  const monitors = useQuery(trpc.monitors.list.queryOptions());
  const [values, setValues] = useState(initial);
  const [slugTouched, setSlugTouched] = useState(Boolean(initial.slug));
  const [slugError, setSlugError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    const slug = slugSchema.safeParse(values.slug);
    if (!slug.success) {
      setSlugError(slug.error.issues[0]?.message ?? "Invalid address");
      return;
    }
    setSlugError(null);
    onSubmit({ ...values, slug: slug.data });
  }

  const toggle = (id: string) =>
    setValues((v) => ({
      ...v,
      monitorIds: v.monitorIds.includes(id)
        ? v.monitorIds.filter((m) => m !== id)
        : [...v.monitorIds, id],
    }));

  return (
    <form onSubmit={submit} className="grid gap-5">
      <div className="grid gap-2">
        <Label htmlFor="title">Title</Label>
        <Input
          id="title"
          required
          placeholder="Acme status"
          value={values.title}
          onChange={(e) => {
            const title = e.target.value;
            setValues((v) => ({ ...v, title, slug: slugTouched ? v.slug : slugify(title) }));
          }}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="slug">Address</Label>
        <div className="flex items-center rounded-md border border-input shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
          <span className="pl-3 text-sm text-muted-foreground">/status/</span>
          <input
            id="slug"
            className="h-9 flex-1 bg-transparent pr-3 text-sm outline-none"
            value={values.slug}
            onChange={(e) => {
              setSlugTouched(true);
              setValues((v) => ({ ...v, slug: e.target.value }));
            }}
          />
        </div>
        {slugError && <p className="text-xs text-destructive">{slugError}</p>}
      </div>
      <div className="grid gap-2">
        <Label htmlFor="description">Description (optional)</Label>
        <Textarea
          id="description"
          rows={2}
          value={values.description}
          onChange={(e) => setValues((v) => ({ ...v, description: e.target.value }))}
        />
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Monitors to show</legend>
        <div className="grid max-h-64 gap-1.5 overflow-y-auto">
          {monitors.data?.length === 0 && (
            <p className="text-sm text-muted-foreground">Create a monitor first.</p>
          )}
          {monitors.data?.map((m) => {
            const checked = values.monitorIds.includes(m.id);
            return (
              <label
                key={m.id}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm transition-colors hover:bg-accent/60",
                  checked && "border-primary/60 bg-primary/5",
                )}
              >
                <input
                  type="checkbox"
                  className="accent-[var(--color-primary)]"
                  checked={checked}
                  onChange={() => toggle(m.id)}
                />
                <StatusDot status={m.status} />
                <span className="font-medium">{m.name}</span>
                <span className="truncate text-xs text-muted-foreground">{m.target}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
