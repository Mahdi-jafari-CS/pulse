import type { Metadata } from "next";
import { AlertChannels } from "./alert-channels";

export const metadata: Metadata = { title: "Alerts" };

export default function AlertsPage() {
  return <AlertChannels />;
}
