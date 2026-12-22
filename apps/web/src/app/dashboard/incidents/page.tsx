import type { Metadata } from "next";
import { IncidentsList } from "./incidents-list";

export const metadata: Metadata = { title: "Incidents" };

export default function IncidentsPage() {
  return <IncidentsList />;
}
