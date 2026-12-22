import { expect, test } from "@playwright/test";

test.describe("public pages", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("landing page links to the demo and sign-in", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("before");
    await expect(page.getByRole("link", { name: "See a live status page" })).toHaveAttribute(
      "href",
      "/status/demo",
    );
    await page.getByRole("link", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/login/);
  });

  test("status page shows monitors, 90-day bars and maintenance", async ({ page }) => {
    await page.goto("/status/demo");
    await expect(page.getByTestId("status-title")).toHaveText("Acme Cloud");
    await expect(page.getByTestId("overall-status")).toBeVisible();
    const monitors = page.getByTestId("status-monitor");
    await expect(monitors).toHaveCount(6);
    await expect(monitors.first().getByTestId("uptime-bars").locator("span")).toHaveCount(90);
    await expect(page.getByTestId("maintenance-notice")).toContainText("Network maintenance");
    await expect(page.getByTestId("incident-timeline")).toBeVisible();
  });

  test("unknown status pages return 404", async ({ page }) => {
    const response = await page.goto("/status/does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  test("dark mode toggles and persists", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/status/demo");
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await page.getByTestId("theme-toggle").click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/dark/);
  });

  test("the dashboard requires sign-in", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login\?callbackUrl=/);
  });

  test("wrong credentials show an error", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("demo@pulse.dev");
    await page.getByLabel("Password").fill("definitely-wrong");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Wrong" })).toHaveText(
      "Wrong email or password",
    );
  });
});

test.describe("API", () => {
  test("health, metrics and auth on tRPC", async ({ request }) => {
    expect((await (await request.get("/api/health")).json()).status).toBe("ok");
    const metrics = await (await request.get("/api/metrics")).text();
    expect(metrics).toContain("pulse_monitors");
    const anonymous = await request.get("/api/trpc/monitors.list", { headers: { cookie: "" } });
    expect(anonymous.status()).toBe(401);
  });
});
