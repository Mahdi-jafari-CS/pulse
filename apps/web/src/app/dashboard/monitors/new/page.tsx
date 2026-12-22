import type { Metadata } from "next";
import { MonitorForm } from "@/components/monitor-form";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "New monitor" };

export default function NewMonitorPage() {
  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <PageHeader
        title="New monitor"
        description="Pulse runs the first check as soon as you save."
      />
      <MonitorForm />
    </div>
  );
}
