import { expect, test, type Page } from '@playwright/test';

type Bootstrap = {
  tenant: { id: string };
  venues: Array<{ id: string }>;
  staff: Array<{ id: string; name: string; role: string }>;
};

const ROLES = [
  'manager',
  'cashier',
  'waiter',
  'kitchen',
  'housekeeping',
] as const;

let adminPin = '1234';

async function bootstrap(page: Page) {
  return (await (
    await page.request.get('/api/bootstrap')
  ).json()) as Bootstrap;
}

async function ensureOwner(page: Page) {
  const initial = await bootstrap(page);
  const owner = initial.staff.find((entry) => entry.role === 'owner');
  expect(owner, 'missing default owner').toBeTruthy();
  let response = await page.request.post('/api/auth/pin', {
    data: { tenant_id: initial.tenant.id, user_id: owner!.id, pin: adminPin },
  });
  if (!response.ok() && adminPin !== '2468') {
    adminPin = '2468';
    response = await page.request.post('/api/auth/pin', {
      data: { tenant_id: initial.tenant.id, user_id: owner!.id, pin: adminPin },
    });
  }
  expect(response.ok()).toBe(true);
  const session = (await response.json()) as { must_change_pin?: boolean };
  if (session.must_change_pin) {
    const changed = await page.request.post('/api/auth/change-pin', {
      data: { current_pin: adminPin, new_pin: '2468' },
    });
    expect(changed.ok()).toBe(true);
    adminPin = '2468';
  }
  return initial.tenant.id;
}

async function ensureStaff(page: Page) {
  const tenantId = await ensureOwner(page);
  const current = await bootstrap(page);
  for (const role of ROLES) {
    if (current.staff.some((entry) => entry.role === role)) continue;
    const response = await page.request.post('/api/staff', {
      data: { name: `E2E ${role}`, pin: '1234', role },
    });
    expect(response.ok(), `could not create ${role}`).toBe(true);
  }
  await page.request.post('/api/auth/logout');
  return tenantId;
}

async function loginAs(
  page: Page,
  role: string,
  options: { autoShift?: boolean } = {},
) {
  if (role === 'owner') {
    await ensureOwner(page);
  } else {
    await ensureStaff(page);
  }
  const state = await bootstrap(page);
  const member = state.staff.find((entry) => entry.role === role);
  expect(member, `missing ${role} user`).toBeTruthy();
  const response = await page.request.post('/api/auth/pin', {
    data: {
      tenant_id: state.tenant.id,
      user_id: member!.id,
      pin: role === 'owner' ? adminPin : '1234',
    },
  });
  expect(response.ok()).toBe(true);
  if (role !== 'owner' && options.autoShift !== false) {
    const venueId = state.venues[0]!.id;
    const active = await page.request.get(
      `/api/shifts/active?venue_id=${encodeURIComponent(venueId)}`,
    );
    if (!(await active.json())) {
      const clockIn = await page.request.post('/api/shifts/clock-in', {
        data: { venue_id: venueId },
      });
      expect(clockIn.ok()).toBe(true);
    }
  }
  await page.goto('/');
  if (role !== 'owner' && options.autoShift === false) {
    await expect(
      page.getByRole('heading', { name: 'Start your shift' }),
    ).toBeVisible();
  } else {
    await expect(
      page.getByRole('navigation', { name: 'Main' }),
    ).toBeVisible();
  }
  return { bootstrap: state, member: member! };
}

async function navButtons(page: Page) {
  return page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('button')
    .allTextContents();
}

test('owner can add, edit and remove staff from the Staff page', async ({
  page,
}) => {
  await loginAs(page, 'owner');
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('button', { name: 'Staff' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Staff', level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Danger zone' }),
  ).toHaveCount(0);

  await page.getByLabel('Name', { exact: true }).fill('UI Kitchen');
  await page.getByLabel('PIN', { exact: true }).fill('6789');
  await page.getByRole('combobox', { name: 'Role' }).selectOption('kitchen');
  await page.getByRole('button', { name: 'Add staff' }).click();

  const rows = page.locator('.staff-admin > div');
  const row = rows.filter({ hasText: 'UI Kitchen' });
  await expect(row).toContainText('Kitchen');
  const index = await row.evaluate((element) =>
    Array.from(element.parentElement!.children).indexOf(element),
  );
  await row.getByRole('button', { name: 'Edit' }).click();
  const editRow = rows.nth(index);
  await editRow.locator('select').selectOption('housekeeping');
  await editRow.getByRole('button', { name: 'Save' }).click();
  await expect(row).toContainText('Housekeeping');

  await row.getByRole('button', { name: 'Remove' }).click();
  await expect(rows.filter({ hasText: 'UI Kitchen' })).toHaveCount(0);
});

test('non-owner staff must clock in before using the app', async ({ page }) => {
  await loginAs(page, 'waiter', { autoShift: false });
  await page.getByRole('button', { name: 'Clock in and continue' }).click();
  await expect(
    page.getByRole('navigation', { name: 'Main' }),
  ).toBeVisible();
});

test('role navigation follows kitchen, housekeeping and manager access', async ({
  page,
}) => {
  await loginAs(page, 'kitchen');
  expect(await navButtons(page)).toEqual(['KDS', 'Shifts']);

  await loginAs(page, 'housekeeping');
  expect(await navButtons(page)).toEqual(['Rooms', 'Shifts']);

  await loginAs(page, 'manager');
  const managerNav = await navButtons(page);
  expect(managerNav).toContain('Staff');
  expect(managerNav).toContain('Stock');
  expect(managerNav).toContain('Rooms');
  expect(managerNav).not.toContain('Settings');

  await loginAs(page, 'owner');
  const ownerNav = await navButtons(page);
  expect(ownerNav).toContain('Staff');
  expect(ownerNav).toContain('Settings');
});

test('shift history shows clock-in and clock-out notes', async ({ page }) => {
  await loginAs(page, 'housekeeping');
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('button', { name: 'Shifts' })
    .click();
  const clockOutButton = page.getByRole('button', { name: 'Clock out' });
  if (await clockOutButton.isVisible().catch(() => false)) {
    await clockOutButton.click();
  }
  await expect(
    page.getByRole('heading', { name: 'Start your shift' }),
  ).toBeVisible();
  await page.getByLabel('Note (optional)').fill('Opening rooms');
  await page.getByRole('button', { name: 'Clock in and continue' }).click();
  await expect(
    page.getByRole('navigation', { name: 'Main' }),
  ).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('button', { name: 'Shifts' })
    .click();

  await page.getByLabel('Clock-out note (optional)').fill('Rooms finished');
  await page.getByRole('button', { name: 'Clock out' }).click();
  await expect(
    page.getByRole('heading', { name: 'Start your shift' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Clock in and continue' }).click();
  await expect(
    page.getByRole('navigation', { name: 'Main' }),
  ).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('button', { name: 'Shifts' })
    .click();

  await expect(page.getByText('In note: Opening rooms')).toBeVisible();
  await expect(page.getByText('Out note: Rooms finished')).toBeVisible();
});

test('owner settings load areas and accept tables', async ({ page }) => {
  await loginAs(page, 'owner');
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('button', { name: 'Settings' })
    .click();
  await expect(page.getByText(/schema 26/)).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Danger zone' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Restart server' }),
  ).toBeDisabled();

  await page.getByLabel('Area name', { exact: true }).fill('E2E Terrace');
  await page.getByRole('button', { name: 'Add area' }).click();
  await expect(
    page.getByRole('heading', { name: 'E2E Terrace', level: 3 }),
  ).toBeVisible();

  const areaRow = () =>
    page.locator('.category-admin-list > div').filter({ hasText: 'E2E' });
  await areaRow().getByRole('button', { name: 'Rename' }).click();
  const editingArea = page
    .locator('.category-admin-list > div')
    .filter({ has: page.getByRole('button', { name: 'Save' }) });
  await editingArea.locator('input').fill('E2E Patio');
  await editingArea.getByRole('button', { name: 'Save' }).click();
  await expect(
    page.getByRole('heading', { name: 'E2E Patio', level: 3 }),
  ).toBeVisible();

  await page.getByRole('combobox', { name: 'Area' }).selectOption({
    label: 'E2E Patio',
  });
  await page.getByLabel('Table name', { exact: true }).fill('T-E2E');
  await page.getByRole('button', { name: 'Add table' }).click();
  await expect(page.getByText('T-E2E', { exact: true })).toBeVisible();
  await expect(
    areaRow().getByRole('button', { name: 'Remove' }),
  ).toBeDisabled();

  await page
    .locator('.split-list > div')
    .filter({ hasText: 'T-E2E' })
    .getByRole('button', { name: 'Remove' })
    .click();
  await expect(page.getByText('T-E2E', { exact: true })).toHaveCount(0);
  page.once('dialog', (dialog) => void dialog.accept());
  await areaRow().getByRole('button', { name: 'Remove' }).click();
  await expect(
    page.getByRole('heading', { name: 'E2E Patio', level: 3 }),
  ).toHaveCount(0);
});

test('tablet widths keep reservations and activity usable', async ({ page }) => {
  await loginAs(page, 'owner');
  for (const width of [768, 820, 834, 912, 1024, 1180]) {
    await page.setViewportSize({ width, height: 1024 });
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('button', { name: 'Reservations' })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Reservations', level: 1 }),
    ).toBeVisible();
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('button', { name: 'Activity' })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Activity', level: 1 }),
    ).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(1);
  }
});

test('owner can create and edit a table reservation', async ({ page }) => {
  await loginAs(page, 'owner');
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('button', { name: 'Reservations' })
    .click();
  await page.locator('.reservation-filters input[type="date"]').fill('2027-01-15');
  const form = page.locator('.reservation-form');
  await form.getByPlaceholder('Guest name').fill('E2E Reservation');
  await form.locator('input[type="date"]').fill('2027-01-15');
  await form.locator('input[type="time"]').fill('20:00');
  await page.getByRole('button', { name: 'Create reservation' }).click();
  await expect(page.getByText('Reservation saved.')).toBeVisible();
  const card = page.locator('.reservation-card').filter({
    hasText: 'E2E Reservation',
  });
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Edit' }).click();
  await expect(
    page.getByRole('heading', { name: 'Edit reservation' }),
  ).toBeVisible();
  await form.getByPlaceholder('Guest name').fill('E2E Reservation Updated');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Reservation updated.')).toBeVisible();
  await expect(
    page.locator('.reservation-card').filter({
      hasText: 'E2E Reservation Updated',
    }),
  ).toBeVisible();
});

test('stock toggle hides Stock from owner and manager', async ({ page }) => {
  await loginAs(page, 'owner');
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('button', { name: 'Settings' })
    .click();
  await page.getByRole('button', { name: 'Turn stock management off' }).click();
  await expect(page.getByText(/Stock management disabled/)).toBeVisible();
  expect(await navButtons(page)).not.toContain('Stock');

  await loginAs(page, 'manager');
  const managerNav = await navButtons(page);
  expect(managerNav).not.toContain('Stock');
  expect(managerNav).not.toContain('Settings');
  expect(managerNav).toContain('Staff');
});

test('registers the service worker and exposes an update check', async ({
  page,
}) => {
  const sw = await page.request.get('/sw.js');
  expect(sw.headers()['cache-control']).toContain('no-cache');
  const version = await page.request.get('/version.json');
  expect(version.headers()['cache-control']).toContain('no-cache');
  await loginAs(page, 'owner');
  await page.waitForFunction(
    async () => Boolean(await navigator.serviceWorker.getRegistration()),
    undefined,
    { timeout: 15_000 },
  );
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('button', { name: 'Settings' })
    .click();
  await page.getByRole('button', { name: 'Check for updates' }).click();
  await expect(page.locator('.notice')).toHaveText(
    /Checked for updates|installed app/,
  );
});
