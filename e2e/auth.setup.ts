import { expect, test as setup } from "@playwright/test";

setup("sign in as the demo user", async ({ page }) => {
  await page.goto("/login");
  // The demo credentials are prefilled; fill them anyway in case that is disabled.
  await page.getByLabel("Email").fill(process.env.DEMO_EMAIL ?? "demo@pulse.dev");
  await page.getByLabel("Password").fill(process.env.DEMO_PASSWORD ?? "pulse-demo");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.context().storageState({ path: "e2e/.auth/demo.json" });
});
