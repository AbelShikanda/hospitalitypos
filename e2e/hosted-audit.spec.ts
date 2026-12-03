import { expect, test } from "@playwright/test";

const EDGE_ONLY = [
  "Settings",
  "Stock",
  "KDS",
  "Rooms",
  "Reports",
  "Shifts",
  "Staff",
  "Reservations",
  "Activity",
];

test("hosted demo hides edge-only controls and reloads offline", async ({
  context,
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("status")).toContainText(/Demo mode/i);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();

  const navigation = page.getByRole("navigation", { name: "Main" });
  const buttons = await navigation.getByRole("button").allTextContents();
  expect(buttons).toEqual(
    expect.arrayContaining(["Tables", "Orders", "Bill", "Menu"]),
  );
  for (const label of EDGE_ONLY) {
    expect(buttons).not.toContain(label);
    await expect(
      page.getByRole("button", { name: label, exact: true }),
    ).toHaveCount(0);
  }

  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
    await page.reload();
  }
  await page.waitForFunction(
    () => Boolean(navigator.serviceWorker.controller),
    undefined,
    { timeout: 15_000 },
  );

  const scope = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return registration.scope;
  });
  expect(new URL(scope).pathname).toBe("/hpos/");

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("status")).toContainText(/Demo mode/i);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
});
