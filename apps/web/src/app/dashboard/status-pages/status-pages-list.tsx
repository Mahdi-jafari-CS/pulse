"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLinkIcon, GlobeIcon, PlusIcon, SettingsIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useTRPC } from "@/trpc/client";
import { StatusPageForm } from "./status-page-form";

export function StatusPagesList() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const pages = useQuery(trpc.statusPages.list.queryOptions());
  const create = useMutation(
    trpc.statusPages.create.mutationOptions({
      onSuccess: async (page) => {
        await queryClient.invalidateQueries({ queryKey: trpc.statusPages.pathKey() });
        setOpen(false);
        toast.success(`/status/${page.slug} is live`);
      },
    }),
  );

  const newButton = (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <PlusIcon /> New status page
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>New status page</DialogTitle>
          <DialogDescription>A public page anyone can open, no sign-in needed.</DialogDescription>
        </DialogHeader>
        <StatusPageForm
          initial={{ title: "", slug: "", description: "", monitorIds: [] }}
          submitLabel="Create page"
          pending={create.isPending}
          error={create.error?.message}
          onSubmit={(values) => create.mutate(values)}
        />
      </DialogContent>
    </Dialog>
  );

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Status pages"
        description="Tell customers what is working, without a support ticket."
        actions={newButton}
      />
      {!pages.data ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-36 rounded-xl" />
        </div>
      ) : pages.data.length === 0 ? (
        <EmptyState
          icon={<GlobeIcon />}
          title="No status pages"
          description="Group monitors on a public page with 90-day uptime history."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {pages.data.map((page) => (
            <Card key={page.id} data-testid="status-page-card">
              <CardHeader>
                <CardTitle>{page.title}</CardTitle>
                <CardDescription className="line-clamp-2">
                  {page.description ?? `/status/${page.slug}`}
                </CardDescription>
              </CardHeader>
              <CardFooter className="mt-auto justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  {page.monitorCount} monitor{page.monitorCount === 1 ? "" : "s"}
                </span>
                <div className="flex gap-2">
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/dashboard/status-pages/${page.id}`}>
                      <SettingsIcon /> Manage
                    </Link>
                  </Button>
                  <Button asChild size="sm">
                    <Link href={`/status/${page.slug}`} target="_blank">
                      <ExternalLinkIcon /> Open
                    </Link>
                  </Button>
                </div>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
