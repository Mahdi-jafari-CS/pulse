import type { Metadata } from "next";
import { MonitorsOverview } from "./monitors-overview";

export const metadata: Metadata = { title: "Monitors" };

export default function DashboardPage() {
  return <MonitorsOverview />;
}
