import type { CheckStatus } from "./types";

export type IncidentAction = "open" | "resolve" | "none";

/**
 * Decides what to do with incidents after a check.
 * A failed check (after retries) opens an incident when none is open;
 * the first successful check afterwards resolves it.
 */
export function decideIncident(status: CheckStatus, hasOpenIncident: boolean): IncidentAction {
  if (status === "down" && !hasOpenIncident) return "open";
  if (status === "up" && hasOpenIncident) return "resolve";
  return "none";
}

/** A short, human readable reason for an incident. */
export function describeFailure(result: { statusCode?: number; error?: string }): string {
  if (result.error) return result.error;
  if (result.statusCode !== undefined) return `Unexpected status code ${result.statusCode}`;
  return "Check failed";
}
