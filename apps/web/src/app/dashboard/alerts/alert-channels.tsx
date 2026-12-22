"use client";

import { alertChannelInputSchema } from "@pulse/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellIcon,
  MailIcon,
  PlusIcon,
  SendIcon,
  ShieldCheckIcon,
  Trash2Icon,
  WebhookIcon,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTRPC } from "@/trpc/client";

function NewChannelDialog() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<"webhook" | "email">("webhook");
  const [values, setValues] = useState({ name: "", target: "", secret: "" });
  const [error, setError] = useState<string | null>(null);
  const create = useMutation(
    trpc.alerts.create.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: trpc.alerts.pathKey() });
        setOpen(false);
        setValues({ name: "", target: "", secret: "" });
        toast.success("Alert channel added");
      },
      onError: (e) => setError(e.message),
    }),
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = alertChannelInputSchema.safeParse(
      type === "webhook" ? { type, ...values } : { type, name: values.name, target: values.target },
    );
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the fields");
      return;
    }
    setError(null);
    create.mutate(parsed.data);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <PlusIcon /> Add channel
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add alert channel</DialogTitle>
          <DialogDescription>
            Alerts are sent when an incident opens and when it resolves.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <Tabs value={type} onValueChange={(v) => setType(v as "webhook" | "email")}>
            <TabsList>
              <TabsTrigger value="webhook">Webhook</TabsTrigger>
              <TabsTrigger value="email">Email</TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="grid gap-2">
            <Label htmlFor="ch-name">Name</Label>
            <Input
              id="ch-name"
              placeholder={type === "webhook" ? "Slack #ops" : "On-call"}
              value={values.name}
              onChange={(e) => setValues({ ...values, name: e.target.value })}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ch-target">
              {type === "webhook" ? "Webhook URL" : "Email address"}
            </Label>
            <Input
              id="ch-target"
              type={type === "webhook" ? "url" : "email"}
              placeholder={type === "webhook" ? "https://hooks.example.com/…" : "ops@example.com"}
              value={values.target}
              onChange={(e) => setValues({ ...values, target: e.target.value })}
            />
          </div>
          {type === "webhook" && (
            <div className="grid gap-2">
              <Label htmlFor="ch-secret">Signing secret (optional)</Label>
              <Input
                id="ch-secret"
                type="password"
                autoComplete="off"
                value={values.secret}
                onChange={(e) => setValues({ ...values, secret: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                Requests carry an <code>x-pulse-signature</code> HMAC-SHA256 header you can verify.
              </p>
            </div>
          )}
          {type === "email" && (
            <p className="text-xs text-muted-foreground">
              Email needs SMTP_URL to be set on the worker.
            </p>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={create.isPending}>
            Add channel
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AlertChannels() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const channels = useQuery(trpc.alerts.list.queryOptions());
  const invalidate = () => queryClient.invalidateQueries({ queryKey: trpc.alerts.pathKey() });
  const setEnabled = useMutation(trpc.alerts.setEnabled.mutationOptions({ onSuccess: invalidate }));
  const remove = useMutation(trpc.alerts.delete.mutationOptions({ onSuccess: invalidate }));
  const test = useMutation(
    trpc.alerts.test.mutationOptions({
      onSuccess: () => toast.success("Test alert queued"),
      onError: (e) => toast.error(e.message),
    }),
  );

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Alerts"
        description="Where Pulse sends incident notifications. Failed deliveries are retried with backoff."
        actions={<NewChannelDialog />}
      />
      {!channels.data ? (
        <Skeleton className="h-40 rounded-xl" />
      ) : channels.data.length === 0 ? (
        <EmptyState
          icon={<BellIcon />}
          title="No alert channels"
          description="Add a webhook (Slack, Discord, n8n, your own API) or an email address."
        />
      ) : (
        <div className="grid gap-3">
          {channels.data.map((channel) => (
            <Card
              key={channel.id}
              className="flex-row items-center gap-4 px-5 py-4"
              data-testid="alert-channel"
            >
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                {channel.type === "webhook" ? (
                  <WebhookIcon className="size-4" />
                ) : (
                  <MailIcon className="size-4" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{channel.name}</span>
                  <Badge variant="outline" className="capitalize">
                    {channel.type}
                  </Badge>
                  {channel.signed && (
                    <Badge variant="up">
                      <ShieldCheckIcon /> Signed
                    </Badge>
                  )}
                </div>
                <p className="truncate text-xs text-muted-foreground">{channel.target}</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => test.mutate({ id: channel.id })}>
                <SendIcon /> <span className="hidden sm:inline">Test</span>
              </Button>
              <Switch
                aria-label={channel.enabled ? "Disable channel" : "Enable channel"}
                checked={channel.enabled}
                onCheckedChange={(enabled) => setEnabled.mutate({ id: channel.id, enabled })}
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Delete ${channel.name}`}
                onClick={() => remove.mutate({ id: channel.id })}
              >
                <Trash2Icon />
              </Button>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
