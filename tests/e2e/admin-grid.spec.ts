// C05-S15: grid table, view bar and Cột menu on the generated admin,
// against the real API and Postgres. Grid parts run from 768px only.
import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import {
  maxColumnWidth,
  minColumnWidth,
} from '../../apps/admin/src/grid-prefs.js';
import {
  expectNoOverflow,
  jsonHeaders,
  loginByUI,
  newEmail,
} from './auth-helpers.js';

async function setup(page: Page) {
  await loginByUI(page, newEmail());
  const created = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: { name: 'Bảng lưới', idempotencyKey: crypto.randomUUID() },
  });
  const { workspaceId } = (await created.json()) as { workspaceId: string };
  const base = `/api/w/${workspaceId}`;
  for (const commands of [
    [
      {
        name: 'platform.install_kit',
        input: { kitId: 'starter', version: '1.0.0' },
      },
    ],
    [
      {
        name: 'contacts.create_contact',
        input: { name: 'Lê Văn Cột', phone: '0901234567', note: 'Ghi chú ẩn' },
      },
      { name: 'tasks.create_task', input: { title: 'Gọi khách' } },
    ],
  ]) {
    const response = await page.request.post(`${base}/commands`, {
      headers: jsonHeaders,
      data: { idempotencyKey: crypto.randomUUID(), commands },
    });
    expect(response.ok()).toBe(true);
  }
  return workspaceId;
}
const heads = (page: Page) =>
  page.locator('.collection-table-head > span').allTextContents();
const gridKeys = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.startsWith('kitbase.grid/')),
  );
async function sessionUser(page: Page) {
  const response = await page.request.get('/api/auth/get-session');
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as {
    user: { id: string; email: string };
  };
  return body.user;
}
const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 768;

test('C05-S15 AC1-4: grid, resize and Cột menu persist in this browser', async ({
  page,
}) => {
  test.skip(!wide(page), 'Bảng lưới chỉ từ 768px');
  const workspaceId = await setup(page);
  await page.goto(`/w/${workspaceId}/collections/contacts.contact`);
  const row = page.locator('.collection-row').first();
  await expect(row).toBeVisible();

  // AC1: icons on heads, sticky head and first column, scroll inside the frame.
  await expect(
    page.locator('.collection-table-head .field-kind-icon'),
  ).toHaveCount(3);
  expect(
    await page
      .locator('.collection-table-head')
      .evaluate((element) => getComputedStyle(element).position),
  ).toBe('sticky');
  expect(
    await row
      .locator('span')
      .first()
      .evaluate((element) => getComputedStyle(element).position),
  ).toBe('sticky');

  // AC2: keyboard resize, kept after reload; unknown saved columns ignored.
  const handle = page.getByRole('separator', {
    name: vi['admin.resize_column'].replace(
      '{field}',
      vi['contacts.field.phone'],
    ),
  });
  const before = Number(await handle.getAttribute('aria-valuenow'));
  await handle.focus();
  await handle.press('ArrowRight');
  await expect(handle).toHaveAttribute('aria-valuenow', String(before + 16));
  await page.reload();
  await expect(
    page.getByRole('separator', {
      name: vi['admin.resize_column'].replace(
        '{field}',
        vi['contacts.field.phone'],
      ),
    }),
  ).toHaveAttribute('aria-valuenow', String(before + 16));
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith('kitbase.grid/'))
        localStorage.setItem(
          key,
          JSON.stringify({
            widths: { gone: 300, phone: 5 },
            order: ['gone', 'email'],
            hidden: ['also_gone', 'note'],
          }),
        );
  });
  await page.reload();
  await expect(page.locator('.collection-row').first()).toBeVisible();
  expect(await heads(page)).toHaveLength(3);
  await expect(
    page.getByRole('separator', {
      name: vi['admin.resize_column'].replace(
        '{field}',
        vi['contacts.field.phone'],
      ),
    }),
  ).toHaveAttribute('aria-valuenow', '80');

  // AC4: hide, reorder by keyboard with the position announced, reset.
  await page
    .getByRole('button', { name: vi['admin.columns'], exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: vi['admin.columns_title'] });
  await expect(dialog.getByText(vi['admin.column_fixed'])).toBeVisible();
  await expect(
    dialog.getByRole('checkbox', { name: vi['contacts.field.note'] }),
  ).not.toBeChecked();
  await dialog
    .getByRole('checkbox', { name: vi['contacts.field.note'] })
    .check();
  await dialog
    .getByRole('checkbox', { name: new RegExp(vi['contacts.field.phone']) })
    .uncheck();
  const handleOf = (name: string) =>
    dialog.getByRole('button', {
      name: vi['admin.column_drag'].replace('{name}', name),
    });
  await handleOf(vi['contacts.field.note']).focus();
  await handleOf(vi['contacts.field.note']).press('ArrowUp');
  await expect(
    dialog.getByText(
      vi['admin.column_moved']
        .replace('{name}', vi['contacts.field.note'])
        .replace('{n}', '3'),
    ),
  ).toBeVisible();
  await dialog
    .getByRole('button', { name: vi['common.close'], exact: true })
    .click();
  await expect
    .poll(async () => (await heads(page)).map((text) => text.trim()))
    .toEqual([
      vi['contacts.field.name'],
      vi['contacts.field.email'],
      vi['contacts.field.note'],
    ]);
  await expect(page.locator('.collection-row').first()).toContainText(
    'Ghi chú ẩn',
  );
  await page.reload();
  await expect(page.locator('.collection-table-head > span')).toHaveCount(3);
  await page
    .getByRole('button', { name: vi['admin.columns'], exact: true })
    .click();
  await page
    .getByRole('button', { name: vi['admin.columns_reset'], exact: true })
    .click();
  await page
    .getByRole('button', { name: vi['common.close'], exact: true })
    .click();
  await expect(
    page.locator('.collection-table-head .field-kind-icon'),
  ).toHaveCount(3);
  await expect(page.locator('.collection-row').first()).not.toContainText(
    'Ghi chú ẩn',
  );
  await expectNoOverflow(page);

  // AC7: no selection column, no "Đã chọn" bar.
  await expect(
    page.locator('.collection-page input[type=checkbox]'),
  ).toHaveCount(0);
});

test('C05-S15 AC3, AC5: view bar, URL carries view and sort but not the search', async ({
  page,
}) => {
  const workspaceId = await setup(page);

  // Contacts has only "Tất cả": plain text with the total, no menu.
  await page.goto(`/w/${workspaceId}/collections/contacts.contact`);
  const bar = page.getByRole('group', { name: vi['admin.views'] });
  await expect(bar.getByText(vi['admin.all'])).toBeVisible();
  await expect(bar.getByText('1', { exact: true })).toBeVisible();
  await expect(
    bar.getByRole('button', { name: new RegExp(vi['admin.all']) }),
  ).toHaveCount(0);

  // A search term never reaches the URL.
  await page.getByLabel(vi['admin.search'], { exact: true }).fill('Lê Văn');
  await page.waitForTimeout(500);
  expect(page.url()).not.toContain('L%C3%AA');
  expect(page.url()).not.toContain('q=');

  // Tasks: menu of Tất cả / Của tôi / Trễ hạn.
  await page.goto(`/w/${workspaceId}/collections/tasks.task`);
  await bar.getByRole('button', { name: new RegExp(vi['admin.all']) }).click();
  const menu = page.getByRole('menu', { name: vi['admin.views'] });
  await expect(menu.getByRole('menuitemradio')).toHaveText([
    vi['admin.all'],
    vi['admin.mine'],
    vi['tasks.due.overdue'],
  ]);
  await menu
    .getByRole('menuitemradio', { name: vi['tasks.due.overdue'] })
    .click();
  await expect.poll(() => page.url()).toContain('view=overdue');

  // The copied URL opens the same view in another tab.
  const other = await page.context().newPage();
  await other.goto(page.url());
  await expect(
    other
      .getByRole('group', { name: vi['admin.views'] })
      .getByRole('button', { name: new RegExp(vi['tasks.due.overdue']) }),
  ).toBeVisible();
  await expectNoOverflow(other);
});

test('C05-309: Cột is a non-modal popover anchored under its button', async ({
  page,
}) => {
  test.skip(!wide(page), 'Bảng lưới chỉ từ 768px');
  const workspaceId = await setup(page);
  await page.goto(`/w/${workspaceId}/collections/contacts.contact`);
  await expect(page.locator('.collection-row').first()).toBeVisible();
  const trigger = page.getByRole('button', {
    name: vi['admin.columns'],
    exact: true,
  });
  await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const popover = page.getByRole('dialog', {
    name: vi['admin.columns_title'],
  });
  await expect(popover).toBeVisible();
  await expect(page.locator('dialog:modal')).toHaveCount(0);
  await expect(page.locator('[aria-modal="true"]')).toHaveCount(0);
  await expect(popover).not.toHaveAttribute('aria-modal', 'true');
  await expect
    .poll(() => popover.evaluate((el) => el.contains(document.activeElement)))
    .toBe(true);
  const triggerBox = await trigger.boundingBox();
  const popBox = await popover.boundingBox();
  expect(triggerBox).not.toBeNull();
  expect(popBox).not.toBeNull();
  if (!triggerBox || !popBox) return;
  expect(popBox.y).toBeGreaterThanOrEqual(triggerBox.y + triggerBox.height);
  expect(popBox.y - (triggerBox.y + triggerBox.height)).toBeLessThanOrEqual(12);
  expect(Math.abs(popBox.x - triggerBox.x)).toBeLessThanOrEqual(16);
  const viewport = page.viewportSize() ?? { width: 1280, height: 800 };
  expect(popBox.x).toBeGreaterThanOrEqual(0);
  expect(popBox.x + popBox.width).toBeLessThanOrEqual(viewport.width);
  expect(popBox.y + popBox.height).toBeLessThanOrEqual(viewport.height);

  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');

  await trigger.click();
  await expect(popover).toBeVisible();
  await page.locator('.collection-page h1').click();
  await expect(popover).toHaveCount(0);

  await trigger.click();
  await expect(popover).toBeVisible();
  await trigger.click();
  await expect(popover).toHaveCount(0);

  await trigger.click();
  await expect(popover).toBeVisible();
  await popover
    .getByRole('button', { name: vi['common.close'], exact: true })
    .click();
  await expect(popover).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(popover).toBeVisible();
  await popover
    .getByRole('button', { name: vi['common.close'], exact: true })
    .focus();
  await page.keyboard.press('Tab');
  await expect(popover).toHaveCount(0);
  await expectNoOverflow(page);
});

test('C05-309: total count reads as "Tất cả, N bản ghi"', async ({ page }) => {
  test.skip(!wide(page), 'Bảng lưới chỉ từ 768px');
  const workspaceId = await setup(page);
  await page.goto(`/w/${workspaceId}/collections/contacts.contact`);
  await expect(page.locator('.collection-row').first()).toBeVisible();
  const bar = page.getByRole('group', { name: vi['admin.views'] });
  const plain = bar.locator('.collection-view-text');
  await expect(plain.locator('.collection-count')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  const spoken = await plain.evaluate((el) => {
    const clone = el.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('[aria-hidden="true"]').forEach((node) => {
      node.remove();
    });
    return clone.textContent.replace(/\s+/g, ' ').trim();
  });
  expect(spoken).toBe(
    `${vi['admin.all']}, ${vi['admin.count'].replace('{count}', '1')}`,
  );

  await page.goto(`/w/${workspaceId}/collections/tasks.task`);
  const allButton = bar.getByRole('button', {
    name: new RegExp(`^${vi['admin.all']}, `),
  });
  await expect(allButton).toHaveAccessibleName(
    new RegExp(`^${vi['admin.all']}, \\d+ bản ghi$`),
  );
  await expect(allButton.locator('.collection-count')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  await allButton.click();
  await page
    .getByRole('menu', { name: vi['admin.views'] })
    .getByRole('menuitemradio', { name: vi['tasks.due.overdue'] })
    .click();
  await expect.poll(() => page.url()).toContain('view=overdue');
  const overdueButton = bar.getByRole('button', {
    name: new RegExp(`^${vi['tasks.due.overdue']}, `),
  });
  await expect(overdueButton).toHaveAccessibleName(
    new RegExp(`^${vi['tasks.due.overdue']}, \\d+ bản ghi$`),
  );
});

test('C05-309: phone cards keep the default columns when desktop hid one', async ({
  page,
}) => {
  test.skip(!wide(page), 'Bảng lưới chỉ từ 768px');
  const workspaceId = await setup(page);
  await page.goto(`/w/${workspaceId}/collections/contacts.contact`);
  await expect(page.locator('.collection-row').first()).toBeVisible();
  await page
    .getByRole('button', { name: vi['admin.columns'], exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: vi['admin.columns_title'] });
  await dialog
    .getByRole('checkbox', { name: new RegExp(vi['contacts.field.phone']) })
    .uncheck();
  await dialog
    .getByRole('button', { name: vi['common.close'], exact: true })
    .click();
  await expect
    .poll(async () => (await heads(page)).map((text) => text.trim()))
    .toEqual([vi['contacts.field.name'], vi['contacts.field.email']]);

  // C05-309: prefs are keyed by the session user id, never the email.
  const user = await sessionUser(page);
  const keys = await gridKeys(page);
  expect(keys.length).toBeGreaterThan(0);
  for (const key of keys) {
    expect(key).not.toContain('@');
    expect(key).not.toContain('%40');
    expect(key).not.toContain(user.email);
    expect(key).not.toContain(encodeURIComponent(user.email));
    expect(key).toContain(user.id);
  }
  await page.reload();
  await expect(page.locator('.collection-row').first()).toBeVisible();
  await expect
    .poll(async () => (await heads(page)).map((text) => text.trim()))
    .toEqual([vi['contacts.field.name'], vi['contacts.field.email']]);
  for (const key of await gridKeys(page)) {
    expect(key).not.toContain('@');
    expect(key).not.toContain('%40');
    expect(key).toContain(user.id);
  }

  await page.setViewportSize({ width: 360, height: 800 });
  const card = page.locator('.collection-row').first();
  await expect(card).toBeVisible();
  await expect(card).toContainText('0901234567');
  await expect(card).not.toContainText('Ghi chú ẩn');
  const hidden = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith('kitbase.grid/'))
      .flatMap((key) => {
        const raw = localStorage.getItem(key);
        const parsed = raw ? (JSON.parse(raw) as { hidden?: string[] }) : {};
        return parsed.hidden ?? [];
      }),
  );
  expect(hidden).toContain('phone');

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect
    .poll(async () => (await heads(page)).map((text) => text.trim()))
    .toEqual([vi['contacts.field.name'], vi['contacts.field.email']]);
});

test('C05-309: without a session user id grid prefs stay in memory only', async ({
  page,
}) => {
  test.skip(!wide(page), 'Bảng lưới chỉ từ 768px');
  const workspaceId = await setup(page);
  await page.goto(`/w/${workspaceId}/collections/contacts.contact`);
  await expect(page.locator('.collection-row').first()).toBeVisible();
  const user = await sessionUser(page);
  const columnsButton = page.getByRole('button', {
    name: vi['admin.columns'],
    exact: true,
  });
  const dialog = page.getByRole('dialog', { name: vi['admin.columns_title'] });
  const hide = async (name: RegExp) => {
    await columnsButton.click();
    await dialog.getByRole('checkbox', { name }).uncheck();
    await dialog
      .getByRole('button', { name: vi['common.close'], exact: true })
      .click();
  };
  await hide(new RegExp(vi['contacts.field.phone']));
  await expect
    .poll(async () => (await heads(page)).map((text) => text.trim()))
    .toEqual([vi['contacts.field.name'], vi['contacts.field.email']]);
  const before = (await gridKeys(page)).sort();
  expect(before.length).toBeGreaterThan(0);
  const noEmailKeys = (keys: string[]) => {
    for (const key of keys) {
      expect(key).not.toContain('@');
      expect(key).not.toContain('%40');
      expect(key).not.toContain(user.email);
      expect(key).not.toContain(encodeURIComponent(user.email));
    }
  };
  noEmailKeys(before);

  // After reload, get-session fails for WorkspaceApp (the login check passes).
  let sessionCalls = 0;
  await page.route('**/api/auth/get-session', (route) => {
    sessionCalls++;
    return sessionCalls === 1
      ? route.continue()
      : route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: '{}',
        });
  });
  await page.reload();
  await expect(page.locator('.collection-row').first()).toBeVisible();
  // No id: defaults apply (phone back), and hiding still works for this visit.
  await expect
    .poll(async () => (await heads(page)).map((text) => text.trim()))
    .toEqual([
      vi['contacts.field.name'],
      vi['contacts.field.phone'],
      vi['contacts.field.email'],
    ]);
  await hide(new RegExp(vi['contacts.field.email']));
  await expect
    .poll(async () => (await heads(page)).map((text) => text.trim()))
    .toEqual([vi['contacts.field.name'], vi['contacts.field.phone']]);
  const after = (await gridKeys(page)).sort();
  expect(after).toEqual(before);
  noEmailKeys(after);
  for (const key of after) expect(key).toContain(user.id);
});

test('C05-309: pointer resize saves, clamps to min and cancels cleanly', async ({
  page,
}) => {
  test.skip(!wide(page), 'Bảng lưới chỉ từ 768px');
  const workspaceId = await setup(page);
  await page.goto(`/w/${workspaceId}/collections/contacts.contact`);
  await expect(page.locator('.collection-row').first()).toBeVisible();
  const phone = () =>
    page.getByRole('separator', {
      name: vi['admin.resize_column'].replace(
        '{field}',
        vi['contacts.field.phone'],
      ),
    });
  const gridCols = () =>
    page
      .locator('.collection-grid')
      .evaluate((el) =>
        (el as HTMLElement).style.getPropertyValue('--grid-cols'),
      );
  const drag = async (dx: number, end: 'up' | 'cancel' = 'up') => {
    const box = await phone().boundingBox();
    if (!box) throw new Error('missing resize handle');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y, { steps: 5 });
    if (end === 'cancel') {
      await phone().dispatchEvent('pointercancel', {
        pointerId: 1,
        bubbles: true,
      });
    }
    await page.mouse.up();
  };
  await expect(phone()).toHaveAttribute(
    'aria-valuemin',
    String(minColumnWidth),
  );
  await expect(phone()).toHaveAttribute(
    'aria-valuemax',
    String(maxColumnWidth),
  );
  const before = Number(await phone().getAttribute('aria-valuenow'));
  await drag(60);
  await expect(phone()).toHaveAttribute('aria-valuenow', String(before + 60));
  await page.reload();
  await expect(phone()).toHaveAttribute('aria-valuenow', String(before + 60));

  await drag(40, 'cancel');
  expect(await gridCols()).toContain(`${String(before + 60)}px`);
  expect(await gridCols()).not.toContain(`${String(before + 100)}px`);
  await expect(phone()).toHaveAttribute('aria-valuenow', String(before + 60));
  await page.reload();
  await expect(phone()).toHaveAttribute('aria-valuenow', String(before + 60));

  await drag(20);
  await expect(phone()).toHaveAttribute('aria-valuenow', String(before + 80));
  await drag(-500);
  await expect(phone()).toHaveAttribute(
    'aria-valuenow',
    String(minColumnWidth),
  );
});
