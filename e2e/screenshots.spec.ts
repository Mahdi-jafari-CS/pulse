import { expect, test, type Page } from "@playwright/test";

/** Captures the README screenshots into docs/screenshots. Run with `pnpm screenshots` against a seeded stack. */
const dir = "docs/screenshots";

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(800);
}

test.describe("README screenshots", () => {
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });

  for (const scheme of ["light", "dark"] as const) {
    test(`dashboard (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto("/dashboard");
      await expect(page.getByTestId("monitor-row").first()).toBeVisible();
      await settle(page);
      await page.screenshot({ path: `${dir}/dashboard-${scheme}.png` });
    });
  }

  test("monitor detail", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/dashboard");
    await page.getByRole("link", { name: "Website" }).click();
    await expect(page.getByTestId("response-chart")).toBeVisible();
    await page.getByRole("tab", { name: "7d" }).click();
    await settle(page);
    await page.screenshot({ path: `${dir}/monitor-detail.png`, fullPage: true });
  });

  test("status page", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/status/demo");
    await settle(page);
    await page.screenshot({ path: `${dir}/status-page.png`, fullPage: true });
  });

  test("status page on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/status/demo");
    await settle(page);
    await page.screenshot({ path: `${dir}/status-page-mobile.png` });
  });

  test("landing page", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await settle(page);
    await page.screenshot({ path: `${dir}/landing.png` });
  });
});
