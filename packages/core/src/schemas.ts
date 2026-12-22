import { z } from "zod";
import { isValidStatusExpression } from "./status-codes";

export const HTTP_METHODS = ["GET", "HEAD", "POST"] as const;
export const INTERVAL_OPTIONS = [30, 60, 120, 300, 600, 900, 1800, 3600] as const;

const name = z.string().trim().min(1, "Name is required").max(80);
const interval = z.coerce.number().int().min(20, "Checks run at most every 20 seconds").max(86400);
const timeout = z.coerce.number().int().min(500).max(60000);
const retries = z.coerce.number().int().min(0).max(5);

const base = {
  name,
  intervalSeconds: interval.default(60),
  timeoutMs: timeout.default(10000),
  retries: retries.default(2),
  paused: z.boolean().default(false),
};

export const httpMonitorSchema = z.object({
  ...base,
  type: z.literal("http"),
  url: z
    .string()
    .trim()
    .pipe(z.url("Enter a full URL"))
    .refine((value) => /^https?:\/\//i.test(value), "Only http and https URLs are supported"),
  method: z.enum(HTTP_METHODS).default("GET"),
  expectedStatus: z
    .string()
    .trim()
    .default("200-299")
    .refine(isValidStatusExpression, "Use codes or ranges, e.g. 200-299,301"),
  keyword: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((value) => (value ? value : undefined)),
});

export const tcpMonitorSchema = z.object({
  ...base,
  type: z.literal("tcp"),
  host: z
    .string()
    .trim()
    .min(1, "Host is required")
    .max(253)
    .regex(/^[a-zA-Z0-9.-]+$|^\[?[0-9a-fA-F:]+\]?$/, "Enter a hostname or IP address"),
  port: z.coerce.number().int().min(1).max(65535),
});

export const monitorInputSchema = z.discriminatedUnion("type", [
  httpMonitorSchema,
  tcpMonitorSchema,
]);
export type MonitorInput = z.infer<typeof monitorInputSchema>;

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Lowercase letters, numbers and dashes only");

export const statusPageInputSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(80),
  slug: slugSchema,
  description: z
    .string()
    .trim()
    .max(280)
    .optional()
    .transform((value) => (value ? value : undefined)),
  monitorIds: z.array(z.uuid()).max(50).default([]),
});
export type StatusPageInput = z.infer<typeof statusPageInputSchema>;

export const maintenanceInputSchema = z
  .object({
    statusPageId: z.uuid(),
    title: z.string().trim().min(1, "Title is required").max(120),
    description: z
      .string()
      .trim()
      .max(500)
      .optional()
      .transform((value) => (value ? value : undefined)),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
  })
  .refine((value) => value.endsAt > value.startsAt, {
    message: "The window must end after it starts",
    path: ["endsAt"],
  });
export type MaintenanceInput = z.infer<typeof maintenanceInputSchema>;

export const alertChannelInputSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("webhook"),
    name: z.string().trim().min(1).max(80),
    target: z.string().trim().pipe(z.url("Enter the webhook URL")),
    secret: z
      .string()
      .trim()
      .max(200)
      .optional()
      .transform((value) => (value ? value : undefined)),
  }),
  z.object({
    type: z.literal("email"),
    name: z.string().trim().min(1).max(80),
    target: z.string().trim().pipe(z.email("Enter an email address")),
    secret: z.undefined().optional(),
  }),
]);
export type AlertChannelInput = z.infer<typeof alertChannelInputSchema>;

export const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(8).max(200),
});
