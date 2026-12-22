"use client";

import { HTTP_METHODS, INTERVAL_OPTIONS, monitorInputSchema, type MonitorInput } from "@pulse/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { GlobeIcon, NetworkIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useTRPC } from "@/trpc/client";

export interface MonitorFormValues {
  type: "http" | "tcp";
  name: string;
  url: string;
  method: (typeof HTTP_METHODS)[number];
  expectedStatus: string;
  keyword: string;
  host: string;
  port: string;
  intervalSeconds: string;
  timeoutMs: string;
  retries: string;
  paused: boolean;
}

export const emptyMonitor: MonitorFormValues = {
  type: "http",
  name: "",
  url: "https://",
  method: "GET",
  expectedStatus: "200-299",
  keyword: "",
  host: "",
  port: "",
  intervalSeconds: "60",
  timeoutMs: "10000",
  retries: "2",
  paused: false,
};

type FieldErrors = Partial<Record<string, string>>;

function intervalLabel(seconds: number) {
  return seconds < 60
    ? `${seconds} seconds`
    : seconds < 3600
      ? `${seconds / 60} minutes`
      : `${seconds / 3600} hour`;
}

function toInput(values: MonitorFormValues): unknown {
  const common = {
    name: values.name,
    intervalSeconds: values.intervalSeconds,
    timeoutMs: values.timeoutMs,
    retries: values.retries,
    paused: values.paused,
  };
  return values.type === "http"
    ? {
        ...common,
        type: "http",
        url: values.url,
        method: values.method,
        expectedStatus: values.expectedStatus,
        keyword: values.keyword,
      }
    : { ...common, type: "tcp", host: values.host, port: values.port };
}

function Field({
  id,
  label,
  hint,
  error,
  children,
  className,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid gap-2", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p className="text-xs text-destructive" id={`${id}-error`}>
          {error}
        </p>
      ) : (
        hint && <p className="text-xs text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}

export function MonitorForm({
  monitorId,
  initial = emptyMonitor,
}: {
  monitorId?: string;
  initial?: MonitorFormValues;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors>({});

  const set = <K extends keyof MonitorFormValues>(key: K, value: MonitorFormValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  const onSuccess = async (monitor: { id: string; name: string }) => {
    await queryClient.invalidateQueries({ queryKey: trpc.monitors.pathKey() });
    toast.success(monitorId ? "Monitor updated" : `${monitor.name} is being checked`);
    router.push(`/dashboard/monitors/${monitor.id}`);
  };
  const onError = (error: {
    message: string;
    data?: { zodError?: Record<string, string[] | undefined> | null } | null;
  }) => {
    const fieldErrors = error.data?.zodError;
    if (fieldErrors) {
      setErrors(
        Object.fromEntries(
          Object.entries(fieldErrors).map(([k, v]) => [k.replace(/^data\./, ""), v?.[0]]),
        ),
      );
    }
    toast.error(
      error.message.startsWith("[") ? "Please fix the highlighted fields" : error.message,
    );
  };

  const create = useMutation(trpc.monitors.create.mutationOptions({ onSuccess, onError }));
  const update = useMutation(trpc.monitors.update.mutationOptions({ onSuccess, onError }));
  const pending = create.isPending || update.isPending;

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = monitorInputSchema.safeParse(toInput(values));
    if (!parsed.success) {
      const flat = z.flattenError(parsed.error).fieldErrors as Record<string, string[] | undefined>;
      setErrors(Object.fromEntries(Object.entries(flat).map(([k, v]) => [k, v?.[0]])));
      return;
    }
    setErrors({});
    const data: MonitorInput = parsed.data;
    if (monitorId) update.mutate({ id: monitorId, data });
    else create.mutate(data);
  }

  const err = (key: string) => errors[key];
  const invalid = (key: string) =>
    errors[key] ? { "aria-invalid": true, "aria-describedby": `${key}-error` } : {};

  return (
    <form onSubmit={submit} className="grid gap-6" noValidate>
      <Card>
        <CardHeader>
          <CardTitle>What to monitor</CardTitle>
          <CardDescription>
            HTTP monitors check a URL; TCP monitors check that a port accepts connections.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Monitor type">
            {(
              [
                {
                  type: "http",
                  title: "HTTP(S)",
                  text: "Status code and keyword",
                  icon: GlobeIcon,
                },
                {
                  type: "tcp",
                  title: "TCP port",
                  text: "Databases, mail, any port",
                  icon: NetworkIcon,
                },
              ] as const
            ).map(({ type, title, text, icon: Icon }) => (
              <button
                key={type}
                type="button"
                role="radio"
                aria-checked={values.type === type}
                data-testid={`type-${type}`}
                onClick={() => set("type", type)}
                className={cn(
                  "flex items-start gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-accent/60",
                  values.type === type && "border-primary bg-primary/5 ring-1 ring-primary",
                )}
              >
                <Icon className="mt-0.5 size-4 text-primary" />
                <span>
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="block text-xs text-muted-foreground">{text}</span>
                </span>
              </button>
            ))}
          </div>

          <Field id="name" label="Name" error={err("name")}>
            <Input
              id="name"
              placeholder="Marketing site"
              value={values.name}
              onChange={(e) => set("name", e.target.value)}
              {...invalid("name")}
            />
          </Field>

          {values.type === "http" ? (
            <>
              <div className="grid gap-5 sm:grid-cols-[1fr_8rem]">
                <Field id="url" label="URL" error={err("url")}>
                  <Input
                    id="url"
                    inputMode="url"
                    value={values.url}
                    onChange={(e) => set("url", e.target.value)}
                    {...invalid("url")}
                  />
                </Field>
                <Field id="method" label="Method">
                  <Select
                    value={values.method}
                    onValueChange={(v) => set("method", v as MonitorFormValues["method"])}
                  >
                    <SelectTrigger id="method">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {HTTP_METHODS.map((m) => (
                        <SelectItem key={m} value={m}>
                          {m}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field
                  id="expectedStatus"
                  label="Expected status codes"
                  hint="Codes or ranges, e.g. 200-299,301"
                  error={err("expectedStatus")}
                >
                  <Input
                    id="expectedStatus"
                    value={values.expectedStatus}
                    onChange={(e) => set("expectedStatus", e.target.value)}
                    {...invalid("expectedStatus")}
                  />
                </Field>
                <Field
                  id="keyword"
                  label="Keyword (optional)"
                  hint="The response body must contain this text"
                  error={err("keyword")}
                >
                  <Input
                    id="keyword"
                    placeholder="Welcome"
                    value={values.keyword}
                    onChange={(e) => set("keyword", e.target.value)}
                  />
                </Field>
              </div>
            </>
          ) : (
            <div className="grid gap-5 sm:grid-cols-[1fr_8rem]">
              <Field id="host" label="Host" error={err("host")}>
                <Input
                  id="host"
                  placeholder="db.example.com"
                  value={values.host}
                  onChange={(e) => set("host", e.target.value)}
                  {...invalid("host")}
                />
              </Field>
              <Field id="port" label="Port" error={err("port")}>
                <Input
                  id="port"
                  inputMode="numeric"
                  placeholder="5432"
                  value={values.port}
                  onChange={(e) => set("port", e.target.value)}
                  {...invalid("port")}
                />
              </Field>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Schedule</CardTitle>
          <CardDescription>
            Failed checks are retried with exponential backoff before an incident opens.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 sm:grid-cols-3">
          <Field id="intervalSeconds" label="Check every" error={err("intervalSeconds")}>
            <Select value={values.intervalSeconds} onValueChange={(v) => set("intervalSeconds", v)}>
              <SelectTrigger id="intervalSeconds">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INTERVAL_OPTIONS.map((s) => (
                  <SelectItem key={s} value={String(s)}>
                    {intervalLabel(s)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field id="timeoutMs" label="Timeout (ms)" error={err("timeoutMs")}>
            <Input
              id="timeoutMs"
              inputMode="numeric"
              value={values.timeoutMs}
              onChange={(e) => set("timeoutMs", e.target.value)}
              {...invalid("timeoutMs")}
            />
          </Field>
          <Field id="retries" label="Retries" error={err("retries")}>
            <Input
              id="retries"
              inputMode="numeric"
              value={values.retries}
              onChange={(e) => set("retries", e.target.value)}
              {...invalid("retries")}
            />
          </Field>
          <div className="flex items-center gap-3 sm:col-span-3">
            <Switch id="paused" checked={values.paused} onCheckedChange={(v) => set("paused", v)} />
            <Label htmlFor="paused" className="font-normal">
              {monitorId ? "Paused" : "Create paused"}
            </Label>
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : monitorId ? "Save changes" : "Create monitor"}
        </Button>
      </div>
    </form>
  );
}
