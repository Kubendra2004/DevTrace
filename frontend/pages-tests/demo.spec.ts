import { test, expect } from "@playwright/test";

test("Pages opens directly, keeps navigation under the project path and uses browser storage", async ({
  page,
}) => {
  const failures: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.protocol.startsWith("http") &&
      !url.pathname.startsWith("/DevTrace/")
    )
      failures.push(url.pathname);
  });
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400) failures.push(response.url());
  });
  await page.goto("./");
  await expect(
    page.getByText("Browser demo", { exact: true }).first(),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await page.getByLabel("Project name").fill("Demo project");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Create project" })
    .click();
  await page.getByRole("button", { name: "Add endpoint", exact: true }).click();
  await page.getByLabel("Endpoint name").fill("Sample service");
  await page.getByLabel("Public URL").fill("https://example.com/unavailable");
  await page.getByLabel("Failures to open incident").fill("1");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add endpoint" })
    .click();
  await page.getByRole("link", { name: "Endpoints", exact: true }).click();
  await expect(page).toHaveURL(/\/DevTrace\/#\/endpoints$/);
  await page.reload();
  await page.getByRole("button", { name: "Check Sample service" }).click();
  await expect(page.getByText("down", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Incidents", exact: true }).click();
  await page.getByRole("button", { name: "Timeline" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Unexpected simulated status",
  );
  expect(failures).toEqual([]);
});
