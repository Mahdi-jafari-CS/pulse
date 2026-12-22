import { expect, test } from "@playwright/test";

const monitorUrl =
  process.env.E2E_MONITOR_URL ??
  `${process.env.E2E_BASE_URL ?? "http://localhost:3000"}/api/health`;
const suffix = Date.now().toString(36);

test("overview lists the seeded monitors with uptime", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Monitors" })).toBeVisible();
  const rows = page.getByTestId("monitor-row");
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeGreaterThanOrEqual(6);
  await expect(page.getByTestId("monitors-table")).toContainText("PostgreSQL");
});

test("monitor detail shows stats, chart, bars and incidents", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Payments (flaky demo)" }).click();
  await expect(page.getByRole("heading", { name: /Payments/ })).toBeVisible();
  await expect(page.getByTestId("stat-value")).toHaveCount(4);
  await expect(page.getByTestId("response-chart")).toBeVisible();
  await page.getByRole("tab", { name: "30d" }).click();
  await expect(page.getByTestId("response-chart")).toBeVisible();
  await expect(page.getByTestId("uptime-bars").locator("span")).toHaveCount(90);
  await expect(page.getByTestId("incident-timeline").locator("li").first()).toBeVisible();
});

test("create an HTTP monitor; the worker checks it and it comes up", async ({ page }) => {
  const name = `E2E health ${suffix}`;
  await page.goto("/dashboard/monitors/new");

  // Client-side validation runs before anything is sent.
  await page.getByRole("button", { name: "Create monitor" }).click();
  await expect(page.getByText("Name is required")).toBeVisible();

  await page.getByLabel("Name").fill(name);
  await page.getByLabel("URL").fill(monitorUrl);
  await page.getByLabel("Keyword (optional)").fill('"status":"ok"');
  await page.getByRole("button", { name: "Create monitor" }).click();

  await expect(page.getByRole("heading", { name })).toBeVisible();
  // The first check is queued on creation and picked up by the worker.
  await expect(page.locator("[data-status=up]").first()).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("cell", { name: "Up" }).first()).toBeVisible();
});

test("create a TCP monitor, pause it and delete it", async ({ page }) => {
  const name = `E2E tcp ${suffix}`;
  await page.goto("/dashboard/monitors/new");
  await page.getByTestId("type-tcp").click();
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Host").fill("127.0.0.1");
  await page.getByLabel("Port").fill("1");
  await page.getByLabel("Retries").fill("0");
  await page.getByRole("button", { name: "Create monitor" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();

  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
  await expect(page.locator("[data-status=paused]").first()).toBeVisible();

  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete monitor" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("link", { name })).toHaveCount(0);
});

test("create a status page with a maintenance window", async ({ page }) => {
  const title = `E2E status ${suffix}`;
  await page.goto("/dashboard/status-pages");
  await page.getByRole("button", { name: "New status page" }).click();
  await page.getByLabel("Title").fill(title);
  await expect(page.getByLabel("Address")).toHaveValue(`e2e-status-${suffix}`);
  await page.getByText("PostgreSQL", { exact: true }).click();
  await page.getByRole("button", { name: "Create page" }).click();

  const card = page.getByTestId("status-page-card").filter({ hasText: title });
  await expect(card).toBeVisible();
  await card.getByRole("link", { name: "Manage" }).click();

  const form = page.getByTestId("maintenance-form");
  await form.getByLabel("Title").fill("E2E maintenance");
  await form.getByRole("button", { name: "Schedule maintenance" }).click();
  await expect(page.getByText("E2E maintenance")).toBeVisible();

  await page.goto(`/status/e2e-status-${suffix}`);
  await expect(page.getByTestId("status-monitor")).toHaveCount(1);
  await expect(page.getByTestId("maintenance-notice")).toContainText("E2E maintenance");
});

test("add a webhook alert channel and send a test alert", async ({ page }) => {
  const name = `E2E hook ${suffix}`;
  await page.goto("/dashboard/alerts");
  await page.getByRole("button", { name: "Add channel" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Webhook URL").fill("https://hooks.example.com/pulse");
  await page.getByLabel("Signing secret (optional)").fill("e2e-signing-key");
  await page.getByRole("dialog").getByRole("button", { name: "Add channel" }).click();

  const channel = page.getByTestId("alert-channel").filter({ hasText: name });
  await expect(channel).toContainText("Signed");
  await channel.getByRole("button", { name: "Test" }).click();
  await expect(page.getByText("Test alert queued")).toBeVisible();
  await channel.getByRole("button", { name: `Delete ${name}` }).click();
  await expect(channel).toHaveCount(0);
});

test("incidents page filters open and resolved incidents", async ({ page }) => {
  await page.goto("/dashboard/incidents");
  await expect(page.getByTestId("incident-timeline")).toBeVisible();
  await page.getByRole("tab", { name: "Resolved" }).click();
  await expect(page.locator("[data-state=resolved]").first()).toBeVisible();
  await expect(page.locator("li[data-state=open]")).toHaveCount(0);
});

test("mobile navigation works", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("link", { name: "Incidents" }).click();
  await expect(page).toHaveURL(/\/dashboard\/incidents$/);
});
