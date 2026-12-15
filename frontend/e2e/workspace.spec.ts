import { test, expect } from "@playwright/test";
test("recovers when the API becomes available", async ({ page }) => {
  await page.route("**/api/v1/auth/refresh", (route) =>
    route.fulfill({ status: 503, body: "Unavailable" }),
  );
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText(
    "Could not reach the API",
  );
  await page.unroute("**/api/v1/auth/refresh");
  await page.getByRole("button", { name: "Retry connection" }).click();
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
});
test("local workspace from registration through recovery and logout", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Create an account" }).click();
  const email = "browser-" + Date.now() + "@example.com";
  await page.getByLabel("Email address").fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("local-browser-password");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await page.getByLabel("Project name").fill("Release checks");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Create project" })
    .click();
  await expect(page.getByText("Awaiting first measurement")).toBeVisible();
  await page.getByRole("button", { name: "Add endpoint", exact: true }).click();
  await page.getByLabel("Endpoint name").fill("Ledger health");
  await page.getByLabel("Public URL").fill("https://fixture.example/cycle");
  await page.getByLabel("Failures to open incident").fill("1");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add endpoint" })
    .click();
  await page.getByRole("link", { name: "Endpoints", exact: true }).click();
  await expect(page.getByText("down", { exact: true })).toBeVisible({
    timeout: 15000,
  });
  await page.getByRole("link", { name: "Incidents", exact: true }).click();
  await page.getByRole("button", { name: "Timeline" }).click();
  await expect(
    page.getByRole("dialog").getByText("Service unavailable", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("link", { name: "Endpoints", exact: true }).click();
  for (let i = 0; i < 2; i++) {
    await page
      .getByRole("button", { name: "Check Ledger health", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Check Ledger health", exact: true }),
    ).toBeEnabled();
  }
  await page.getByRole("button", { name: "Results for Ledger health" }).click();
  await page.getByRole("button", { name: "Diagnose" }).first().click();
  await expect(
    page.getByRole("heading", { name: "Possible causes" }),
  ).toBeVisible();
  await page
    .getByRole("dialog", { name: "Trace intelligence" })
    .getByRole("button", { name: "Close dialog" })
    .click();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("link", { name: "Incidents", exact: true }).click();
  await expect(page.getByText("resolved", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Playground", exact: true }).click();
  await page.getByLabel("Request URL").fill("https://fixture.example/echo");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.locator("pre")).toContainText('"method": "GET"');
  await page.getByRole("link", { name: "History", exact: true }).click();
  await expect(
    page.getByRole("cell", { name: /fixture.example/ }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("cell", { name: /fixture.example/ }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByLabel("Appearance").selectOption("light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("local-browser-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Account settings" }),
  ).toBeVisible();
});
