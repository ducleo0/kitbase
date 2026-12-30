// K01-S04: Tồn kho on the generated admin, end to end against the real API
// and database. No fakes: the screens come from the sales kit metadata.
// Owner opens stock from a product variant, sees the Kho detail and ledger,
// is refused a second opening and undoes it from the save toast; the stock
// list filters Sắp hết / Hết hàng; staff see stock without the opening
// command. Runs at 1280px (desktop) and 360px (mobile).
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { salesKit } from '../../packages/kits/sales/manifest.js';
import {
  Kysely,
  PostgresDialect,
  sql,
  z,
} from '../../packages/platform/tenancy/test-runtime.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import {
  command,
  expectNoOverflow,
  joinStaff,
  jsonHeaders,
  loginByUI,
  newEmail,
} from './auth-helpers.js';

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

async function query(page: Page, base: string, name: string, input: object) {
  const response = await page.request.post(`${base}/queries`, {
    headers: jsonHeaders,
    data: { queries: [{ name, input }] },
  });
  expect(response.ok(), name).toBe(true);
  const body = (await response.json()) as {
    results: { ok: boolean; code?: string; data?: unknown }[];
  };
  const first = body.results[0];
  expect(first?.ok, `${name}: ${first?.code ?? ''}`).toBe(true);
  return first?.data;
}

/** The admin's own undo path: propose the inverse draft, then approve it. */
async function undoRun(page: Page, base: string, runId: string) {
  const proposedResponse = await page.request.post(
    `${base}/runs/${runId}/undo`,
    {
      headers: jsonHeaders,
    },
  );
  expect(proposedResponse.ok()).toBe(true);
  const proposed = (await proposedResponse.json()) as {
    status: string;
    id?: string;
  };
  if (proposed.status === 'draft') {
    const appliedResponse = await page.request.post(
      `${base}/changesets/${proposed.id ?? ''}/apply`,
      { headers: jsonHeaders },
    );
    expect(appliedResponse.ok()).toBe(true);
    expect((await appliedResponse.json()) as { status: string }).toMatchObject({
      status: 'applied',
    });
  } else {
    expect(proposed.status).toBe('applied');
  }
}

async function ownerWorkspace(page: Page, name: string) {
  await loginByUI(page, newEmail());
  const created = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: { name, idempotencyKey: crypto.randomUUID() },
  });
  expect(created.ok()).toBe(true);
  const { workspaceId } = (await created.json()) as { workspaceId: string };
  const base = `/api/w/${workspaceId}`;
  await command(page, base, 'platform.install_kit', {
    kitId: 'sales',
    version: salesKit.version,
  });
  return { workspaceId, base };
}

/** A tracked product with one option value per variant. */
async function productWithVariants(
  page: Page,
  base: string,
  name: string,
  values: string[],
) {
  const created = await command(page, base, 'catalog.create_product', {
    name,
    price: 100_000,
  });
  const productId = (created.outputs[0] as { productId?: string }).productId;
  if (!productId) throw new Error('Missing productId');
  const options = await command(page, base, 'catalog.set_product_options', {
    productId,
    options: [{ name: 'Loại', values }],
  });
  const variantIds =
    (options.outputs[0] as { variantIds?: string[] }).variantIds ?? [];
  if (variantIds.length !== values.length) throw new Error('Missing variants');
  const resolved = (await query(page, base, 'catalog.resolve_variants', {
    ids: variantIds,
  })) as {
    items: { id: string; trackStock: boolean; displayName: string }[];
  };
  if (!resolved.items.every((item) => item.trackStock))
    throw new Error('Variants must track stock');
  return {
    productId,
    variantIds,
    names: Object.fromEntries(
      resolved.items.map((item) => [item.id, item.displayName]),
    ) as Record<string, string>,
  };
}

const navigation = (page: Page) =>
  page.getByRole('navigation', { name: vi['commands.nav.label'] });
/** On a phone the navigation sits behind a toggle. */
async function showNav(page: Page) {
  const toggle = page.getByRole('button', {
    name: vi['admin.navigation'],
    exact: true,
  });
  if (
    (await toggle.isVisible()) &&
    (await toggle.getAttribute('aria-expanded')) !== 'true'
  )
    await toggle.click();
}
async function openNav(page: Page, label: string) {
  await showNav(page);
  await navigation(page)
    .getByRole('button', { name: label, exact: true })
    .click();
}

const fieldValue = (page: Page, label: string) =>
  page
    .locator('.record-detail dl > div')
    .filter({
      // Exact label: "Thay đổi" is also the start of "Thay đổi đang giữ".
      has: page.getByText(label, { exact: true }),
    })
    .locator('dd');

/** Fixture: add a receipt movement with a docref to a catalog variant. */
async function seedReceiptMovement(
  workspaceId: string,
  variantId: string,
  onHandAfter: number,
) {
  const urls = z
    .object({ adminUrl: z.url(), appUrl: z.url(), sysUrl: z.url() })
    .parse(
      JSON.parse(
        await readFile(
          join(
            tmpdir(),
            `kitbase-e2e-database-${process.env.E2E_API_PORT ?? '3001'}.json`,
          ),
          'utf8',
        ),
      ),
    );
  const admin = new Kysely<unknown>({
    dialect: new PostgresDialect({ pool: createPool(urls.adminUrl) }),
  });
  const movementId = crypto.randomUUID();
  try {
    await admin.transaction().execute(async (tx) => {
      await sql`set local session_replication_role = replica`.execute(tx);
      await sql`insert into inventory.stock_movement(workspace_id,id,stock_level_id,variant_id,on_hand_delta,reserved_delta,on_hand_after,reserved_after,reason,source_entity,source_id,actor_member_id,created_at)
        values (${workspaceId},${movementId},${variantId},${variantId},2,0,${onHandAfter},0,'receipt','catalog.variant',${variantId},${null},clock_timestamp())`.execute(
        tx,
      );
      await sql`update inventory.stock_level set on_hand=${onHandAfter}, updated_at=clock_timestamp()
        where workspace_id=${workspaceId} and id=${variantId}`.execute(tx);
    });
  } finally {
    await admin.destroy();
  }
  return movementId;
}

test('K01-S04 AC1, AC2, AC5, AC9, AC11: owner opens stock from the variant page, sees the ledger, is refused a second opening and undoes it', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const { workspaceId, base } = await ownerWorkspace(page, 'Tiệm tồn kho');
  const product = await productWithVariants(page, base, 'Áo thun', [
    'Đỏ',
    'Xanh',
  ]);
  const [mainId, otherId] = product.variantIds;
  if (!mainId || !otherId) throw new Error('Missing variants');
  const mainName = product.names[mainId] ?? '';
  const otherName = product.names[otherId] ?? '';

  // AC11: a tracked variant with no movement is not in Kho nor Hết hàng.
  const before = (await query(page, base, 'inventory.search_stock', {})) as {
    items: unknown[];
  };
  expect(before.items).toEqual([]);
  const outBefore = (await query(page, base, 'inventory.search_stock', {
    namedFilter: 'out',
  })) as { items: unknown[] };
  expect(outBefore.items).toEqual([]);
  await page.goto(`/w/${workspaceId}`);
  await openNav(page, vi['inventory.module.label']);
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: vi['inventory.module.label'],
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator('.collection-row')).toHaveCount(0);

  // AC11: the variant page offers Nhập tồn đầu to the owner.
  await page.goto(`/w/${workspaceId}/collections/catalog.variant/${mainId}`);
  await expect(
    page.getByRole('heading', { level: 1, name: mainName, exact: true }),
  ).toBeVisible();
  const openStock = () =>
    page.getByRole('button', {
      name: vi['inventory.opening'],
      exact: true,
    });
  await expect(openStock()).toBeVisible();
  await openStock().click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', {
      name: fill(vi['inventory.opening.title'], { name: mainName }),
      exact: true,
    }),
  ).toBeVisible();
  // K01-S05: the opening quantity has its own label, not "Thay đổi".
  await expect(dialog.getByLabel(vi['inventory.opening.field'])).toBeVisible();
  await expect(dialog.getByLabel(vi['inventory.ledger.change'])).toHaveCount(0);
  await dialog.locator('#record-field-quantity').fill('10');
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`inventory-opening-${info.project.name}.png`),
    fullPage: true,
  });
  await dialog
    .getByRole('button', { name: vi['inventory.opening'], exact: true })
    .click();
  await expect(dialog).toBeHidden();
  const toast = page.locator('.record-toast');
  await expect(
    toast.getByText(
      fill(vi['inventory.opening.done_saved'], { name: mainName }),
      { exact: true },
    ),
  ).toBeVisible();

  // AC1: the stock row is created with 10 / 0 / 10 and one ledger row.
  const stock = (await query(page, base, 'inventory.get_stock', {
    variantIds: [mainId],
  })) as {
    items: {
      variantId: string;
      onHand: number;
      reserved: number;
      available: number;
      stockStatus: string;
    }[];
  };
  expect(stock.items).toEqual([
    expect.objectContaining({
      variantId: mainId,
      onHand: 10,
      reserved: 0,
      available: 10,
      stockStatus: 'ok',
    }),
  ]);
  const movements = (await query(page, base, 'inventory.list_movements', {
    filter: { variant_id: { eq: mainId } },
  })) as {
    items: {
      reason: string;
      on_hand_delta: number;
      on_hand_after: number;
    }[];
  };
  expect(movements.items).toHaveLength(1);
  expect(movements.items[0]).toMatchObject({
    reason: 'opening',
    on_hand_delta: 10,
    on_hand_after: 10,
  });

  // AC1, AC5 in the UI: a second tab keeps the owner's save toast alive on
  // the variant page while the stock screens are read in the same session.
  const view = await page.context().newPage();
  try {
    await view.goto(`/w/${workspaceId}/collections/inventory.stock_level`);
    await expect(
      view.getByRole('heading', {
        level: 1,
        name: vi['inventory.module.label'],
        exact: true,
      }),
    ).toBeVisible();
    const rows = view.locator('.collection-row');
    await expect(rows).toHaveCount(1);
    const row = rows.filter({ hasText: mainName });
    await expect(row).toHaveCount(1);
    await expect(row).not.toContainText(otherName);
    await expect(row.locator('.num-value')).toHaveText(['10', '0', '10']);
    await row.click({ position: { x: 2, y: 2 } });
    await expect(view).toHaveURL(
      /\/collections\/inventory\.stock_level\/[0-9a-f-]+$/,
    );
    await expect(
      view.getByRole('heading', { level: 1, name: mainName, exact: true }),
    ).toBeVisible();
    await expect(fieldValue(view, vi['inventory.field.on_hand'])).toHaveText(
      '10',
    );
    await expect(fieldValue(view, vi['inventory.field.reserved'])).toHaveText(
      '0',
    );
    await expect(fieldValue(view, vi['inventory.field.available'])).toHaveText(
      '10',
    );
    // The detail carries the ledger block; its row opens the "Tồn ban đầu"
    // movement, newest first.
    const ledger = view.getByRole('region', {
      name: vi['inventory.ledger'],
      exact: true,
    });
    await expect(ledger.getByRole('link')).toHaveCount(1);
    await expect(ledger.getByRole('link')).toHaveText(
      vi['inventory.reason.opening'],
    );
    await expectNoOverflow(view);
    await view.screenshot({
      path: info.outputPath(`inventory-stock-detail-${info.project.name}.png`),
      fullPage: true,
    });
    await ledger.getByRole('link').click();
    await expect(view).toHaveURL(
      /\/collections\/inventory\.stock_movement\/[0-9a-f-]+$/,
    );
    await expect(fieldValue(view, vi['inventory.ledger.reason'])).toHaveText(
      vi['inventory.reason.opening'],
    );
    await expect(fieldValue(view, vi['inventory.ledger.change'])).toHaveText(
      '10',
    );
    await expect(fieldValue(view, vi['inventory.ledger.doc'])).toHaveText('');
  } finally {
    await view.close();
  }

  // AC2: opening a second time is refused with the copy key, nothing changes.
  await expect(toast).toBeVisible();
  await openStock().click();
  const again = page.getByRole('dialog');
  await again.locator('#record-field-quantity').fill('5');
  await again
    .getByRole('button', { name: vi['inventory.opening'], exact: true })
    .click();
  await expect(
    again.getByText(vi['inventory.error.opening_exists'], { exact: true }),
  ).toBeVisible();
  await expect(again).toBeVisible();
  const unchanged = (await query(page, base, 'inventory.get_stock', {
    variantIds: [mainId],
  })) as { items: { onHand: number }[] };
  expect(unchanged.items[0]?.onHand).toBe(10);
  await again
    .getByRole('button', { name: vi['common.close'], exact: true })
    .click();
  await expect(again).toBeHidden();

  // AC9: Hoàn tác on the save toast brings stock back to 0 and adds the
  // reversal ledger row.
  await expect(
    toast.getByRole('button', { name: vi['admin.undo'], exact: true }),
  ).toBeVisible();
  await toast
    .getByRole('button', { name: vi['admin.undo'], exact: true })
    .click();
  await expect(toast).toContainText(vi['admin.undone']);
  await expect(
    toast.getByRole('button', { name: vi['admin.undo'], exact: true }),
  ).toHaveCount(0);
  await expect
    .poll(async () => {
      const after = (await query(page, base, 'inventory.get_stock', {
        variantIds: [mainId],
      })) as { items: { onHand: number; available: number }[] };
      return after.items[0];
    })
    .toMatchObject({ onHand: 0, available: 0 });
  const reversed = (await query(page, base, 'inventory.list_movements', {
    filter: { variant_id: { eq: mainId } },
  })) as {
    items: { reason: string; on_hand_delta: number; on_hand_after: number }[];
  };
  expect(reversed.items).toHaveLength(2);
  expect(reversed.items[0]).toMatchObject({
    reason: 'opening',
    on_hand_delta: -10,
    on_hand_after: 0,
  });
  expect(reversed.items[1]).toMatchObject({
    reason: 'opening',
    on_hand_delta: 10,
    on_hand_after: 10,
  });
  await expectNoOverflow(page);
});

test('K01-S04 AC4: stock list filters Sắp hết and Hết hàng return the matching variants', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const { workspaceId, base } = await ownerWorkspace(page, 'Tiệm lọc tồn');
  const product = await productWithVariants(page, base, 'Thùng nước', [
    'Còn hai',
    'Hết sạch',
    'Còn mười',
  ]);
  const [lowId, outId, okId] = product.variantIds;
  if (!lowId || !outId || !okId) throw new Error('Missing variants');
  const lowName = product.names[lowId] ?? '';
  const outName = product.names[outId] ?? '';
  const okName = product.names[okId] ?? '';
  // Available 2 (threshold 3) → low; opening 1 then its undo → 0 → out;
  // available 10 → ok.
  await command(page, base, 'inventory.set_opening_stock', {
    variantId: lowId,
    quantity: 2,
  });
  const outOpening = await command(page, base, 'inventory.set_opening_stock', {
    variantId: outId,
    quantity: 1,
  });
  await undoRun(page, base, outOpening.runId);
  await command(page, base, 'inventory.set_opening_stock', {
    variantId: okId,
    quantity: 10,
  });

  await page.goto(`/w/${workspaceId}`);
  await openNav(page, vi['inventory.module.label']);
  const rows = page.locator('.collection-row');
  await expect(rows).toHaveCount(3);
  await expect(
    rows.filter({ hasText: lowName }).locator('.num-value'),
  ).toHaveText(['2', '0', '2']);
  await expect(
    rows.filter({ hasText: outName }).locator('.num-value'),
  ).toHaveText(['0', '0', '0']);
  await expect(
    rows.filter({ hasText: okName }).locator('.num-value'),
  ).toHaveText(['10', '0', '10']);

  const viewMenu = page
    .getByRole('group', { name: vi['admin.views'], exact: true })
    .getByRole('button')
    .first();
  await viewMenu.click();
  await page
    .getByRole('menuitemradio', { name: vi['inventory.view.low'], exact: true })
    .click();
  await expect(rows).toHaveCount(1);
  await expect(rows.filter({ hasText: lowName })).toHaveCount(1);
  await expect(rows.filter({ hasText: outName })).toHaveCount(0);
  await expect(rows.filter({ hasText: okName })).toHaveCount(0);
  await expect(
    rows.filter({ hasText: lowName }).locator('.num-value'),
  ).toHaveText(['2', '0', '2']);
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`inventory-filter-low-${info.project.name}.png`),
    fullPage: true,
  });

  await viewMenu.click();
  await page
    .getByRole('menuitemradio', { name: vi['inventory.view.out'], exact: true })
    .click();
  await expect(rows).toHaveCount(1);
  await expect(rows.filter({ hasText: outName })).toHaveCount(1);
  await expect(rows.filter({ hasText: lowName })).toHaveCount(0);
  await expect(rows.filter({ hasText: okName })).toHaveCount(0);
  await expect(
    rows.filter({ hasText: outName }).locator('.num-value'),
  ).toHaveText(['0', '0', '0']);
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`inventory-filter-out-${info.project.name}.png`),
    fullPage: true,
  });
});

test('K01-S04 AC5: variant page shows Tồn thực, Đang giữ, Có thể bán; the ledger names reasons and shows a document ref', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const { workspaceId, base } = await ownerWorkspace(page, 'Tiệm chứng từ');
  const product = await productWithVariants(page, base, 'Áo khoác', ['Đen']);
  const variantId = product.variantIds[0];
  if (!variantId) throw new Error('Missing variant');
  const name = product.names[variantId] ?? '';
  await command(page, base, 'inventory.set_opening_stock', {
    variantId,
    quantity: 5,
  });
  const receiptId = await seedReceiptMovement(workspaceId, variantId, 7);

  // AC5: the catalog variant page reads the three numbers through include.ext.
  await page.goto(`/w/${workspaceId}/collections/catalog.variant/${variantId}`);
  await expect(
    page.getByRole('heading', { level: 1, name, exact: true }),
  ).toBeVisible();
  await expect(fieldValue(page, vi['inventory.field.on_hand'])).toHaveText('7');
  await expect(fieldValue(page, vi['inventory.field.reserved'])).toHaveText(
    '0',
  );
  await expect(fieldValue(page, vi['inventory.field.available'])).toHaveText(
    '7',
  );
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`inventory-variant-ext-${info.project.name}.png`),
    fullPage: true,
  });

  const movements = (await query(page, base, 'inventory.list_movements', {
    filter: { variant_id: { eq: variantId } },
    include: { refs: true },
  })) as {
    items: {
      id: string;
      refs?: { source_id?: { title: string | null; hidden: boolean } };
    }[];
  };
  const receipt = movements.items.find((item) => item.id === receiptId);
  const docTitle = receipt?.refs?.source_id?.title ?? '';
  expect(docTitle).not.toBe('');
  const detailById = (await query(page, base, 'inventory.list_movements', {
    ids: [receiptId],
    include: { refs: true },
  })) as {
    items: {
      id: string;
      refs?: { source_id?: { title: string | null; hidden: boolean } };
    }[];
  };
  expect(detailById.items[0]?.refs?.source_id).toMatchObject({
    title: docTitle,
    hidden: false,
  });

  // The stock detail ledger names both enum reasons and links the document.
  await page.goto(
    `/w/${workspaceId}/collections/inventory.stock_level/${variantId}`,
  );
  const ledger = page.getByRole('region', {
    name: vi['inventory.ledger'],
    exact: true,
  });
  await expect(ledger.getByRole('link')).toHaveText([
    vi['inventory.reason.receipt'],
    vi['inventory.reason.opening'],
  ]);
  await ledger
    .getByRole('link', { name: vi['inventory.reason.receipt'], exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/inventory\\.stock_movement/${receiptId}$`),
  );
  const doc = fieldValue(page, vi['inventory.ledger.doc']);
  await expect(doc).toHaveText(docTitle);
  await expect(doc.locator('a.mono')).toHaveText(docTitle);
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`inventory-ledger-docref-${info.project.name}.png`),
    fullPage: true,
  });

  // The movement list has the document column; the opening row stays blank.
  await page.goto(`/w/${workspaceId}/collections/inventory.stock_movement`);
  const receiptRow = page
    .locator('.collection-row')
    .filter({ hasText: vi['inventory.reason.receipt'] });
  await expect(receiptRow).toHaveCount(1);
  await expect(receiptRow.locator('.mono')).toHaveText(docTitle);
  const openingRow = page
    .locator('.collection-row')
    .filter({ hasText: vi['inventory.reason.opening'] });
  await expect(openingRow).toHaveCount(1);
  await expect(openingRow.locator('.mono')).toHaveCount(0);
});

test('K01-S05 AC1, AC2, AC3, AC4, AC6: owner counts stock and adds or subtracts stock from the stock detail, and undoes it', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const { workspaceId, base } = await ownerWorkspace(page, 'Tiệm kiểm tồn');
  const product = await productWithVariants(page, base, 'Áo sơ mi', ['Trắng']);
  const variantId = product.variantIds[0];
  if (!variantId) throw new Error('Missing variant');
  const name = product.names[variantId] ?? '';
  await command(page, base, 'inventory.set_opening_stock', {
    variantId,
    quantity: 10,
  });

  await page.goto(
    `/w/${workspaceId}/collections/inventory.stock_level/${variantId}`,
  );
  await expect(
    page.getByRole('heading', { level: 1, name, exact: true }),
  ).toBeVisible();
  await expect(fieldValue(page, vi['inventory.field.on_hand'])).toHaveText(
    '10',
  );

  // Kiểm kho is the primary action on the stock detail.
  await expect(page.locator('.record-commands button.primary')).toHaveText(
    vi['inventory.count'],
  );
  await expect(
    page.getByRole('button', {
      name: vi['inventory.adjust.delta'],
      exact: true,
    }),
  ).toHaveCount(0);

  await page
    .getByRole('button', { name: vi['inventory.count'], exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', {
      name: fill(vi['inventory.count.title'], { name }),
      exact: true,
    }),
  ).toBeVisible();
  await expect(dialog.getByLabel(vi['inventory.adjust.counted'])).toBeVisible();
  await expect(dialog.getByLabel(vi['inventory.adjust.reason'])).toBeVisible();
  await expect(dialog.getByLabel(vi['inventory.adjust.note'])).toBeVisible();
  const countReason = dialog.getByLabel(vi['inventory.adjust.reason']);
  await expect(countReason.locator('option:not([value=""])')).toHaveText([
    vi['inventory.reason.stocktake'],
    vi['inventory.reason.lost'],
    vi['inventory.reason.damaged'],
    vi['inventory.reason.internal'],
    vi['inventory.reason.other'],
  ]);
  const submitCount = dialog.getByRole('button', {
    name: vi['inventory.count'],
    exact: true,
  });

  // Counted 10 equals on hand: refused with no difference, form stays open.
  await dialog.getByLabel(vi['inventory.adjust.counted']).fill('10');
  await countReason.selectOption('lost');
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`inventory-count-${info.project.name}.png`),
    fullPage: true,
  });
  await submitCount.click();
  await expect(
    dialog.getByText(vi['inventory.adjust.no_diff'], { exact: true }),
  ).toBeVisible();

  // Counted 9, reason Hàng mất: saves and adds a ledger row.
  await dialog.getByLabel(vi['inventory.adjust.counted']).fill('9');
  await submitCount.click();
  await expect(dialog).toBeHidden();
  const toast = page.locator('.record-toast');
  await expect(
    toast.getByText(fill(vi['inventory.count.done'], { name }), {
      exact: true,
    }),
  ).toBeVisible();
  await expect(fieldValue(page, vi['inventory.field.on_hand'])).toHaveText('9');
  const ledger = page.getByRole('region', {
    name: vi['inventory.ledger'],
    exact: true,
  });
  await expect(ledger.getByRole('link')).toHaveCount(2);
  const afterCount = (await query(page, base, 'inventory.list_movements', {
    filter: { variant_id: { eq: variantId } },
  })) as {
    items: { reason: string; on_hand_delta: number; on_hand_after: number }[];
  };
  expect(afterCount.items).toHaveLength(2);
  expect(afterCount.items[0]).toMatchObject({
    reason: 'lost',
    on_hand_delta: -1,
    on_hand_after: 9,
  });

  // Cộng hoặc trừ sits in the "…" menu and offers four reasons.
  await page
    .getByRole('button', { name: vi['admin.page_more'], exact: true })
    .click();
  const menu = page.getByRole('menu', { name: vi['admin.page_more'] });
  await expect(menu).toBeVisible();
  const adjustItem = menu.getByRole('menuitem', {
    name: vi['inventory.adjust.delta'],
    exact: true,
  });
  await expect(adjustItem).toBeVisible();
  await adjustItem.click();
  await expect(menu).toBeHidden();
  await expect(
    dialog.getByRole('heading', {
      name: fill(vi['inventory.delta.title'], { name }),
      exact: true,
    }),
  ).toBeVisible();
  const delta = dialog.getByLabel(vi['inventory.adjust.delta_field']);
  const adjustReason = dialog.getByLabel(vi['inventory.adjust.reason']);
  await expect(delta).toBeVisible();
  await expect(adjustReason).toBeVisible();
  await expect(dialog.getByLabel(vi['inventory.adjust.note'])).toBeVisible();
  await expect(adjustReason.locator('option:not([value=""])')).toHaveText([
    vi['inventory.reason.lost'],
    vi['inventory.reason.damaged'],
    vi['inventory.reason.internal'],
    vi['inventory.reason.other'],
  ]);
  const submitAdjust = dialog.getByRole('button', {
    name: vi['inventory.adjust.delta'],
    exact: true,
  });

  // −2 (U+2212), Hàng hỏng: 9 → 7.
  await delta.fill('−2');
  await adjustReason.selectOption('damaged');
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`inventory-adjust-${info.project.name}.png`),
    fullPage: true,
  });
  await submitAdjust.click();
  await expect(dialog).toBeHidden();
  await expect(fieldValue(page, vi['inventory.field.on_hand'])).toHaveText('7');

  // Delta 0 is refused in the form.
  await page
    .getByRole('button', { name: vi['admin.page_more'], exact: true })
    .click();
  await menu
    .getByRole('menuitem', {
      name: vi['inventory.adjust.delta'],
      exact: true,
    })
    .click();
  await expect(menu).toBeHidden();
  await expect(
    dialog.getByRole('heading', {
      name: fill(vi['inventory.delta.title'], { name }),
      exact: true,
    }),
  ).toBeVisible();
  await delta.fill('0');
  await adjustReason.selectOption('damaged');
  await submitAdjust.click();
  await expect(
    dialog.getByText(vi['inventory.adjust.error_delta'], { exact: true }),
  ).toBeVisible();

  // +1 Khác needs a note; then the note lets it save: 7 → 8.
  await delta.fill('1');
  await adjustReason.selectOption('other');
  await submitAdjust.click();
  await expect(dialog.locator('#record-field-note-error')).toContainText(
    vi['orders.error.reason_note'],
  );
  await dialog
    .getByLabel(vi['inventory.adjust.note'])
    .fill('Tìm thấy thêm trong kho');
  await submitAdjust.click();
  await expect(dialog).toBeHidden();
  await expect(fieldValue(page, vi['inventory.field.on_hand'])).toHaveText('8');
  await expect(
    toast.getByText(fill(vi['inventory.delta.done'], { name }), {
      exact: true,
    }),
  ).toBeVisible();

  // Undo on the toast brings stock back to 7.
  await toast
    .getByRole('button', { name: vi['admin.undo'], exact: true })
    .click();
  await expect(toast).toContainText(vi['admin.undone']);
  await expect(fieldValue(page, vi['inventory.field.on_hand'])).toHaveText('7');
  await expect
    .poll(async () => {
      const after = (await query(page, base, 'inventory.get_stock', {
        variantIds: [variantId],
      })) as { items: { onHand: number }[] };
      return after.items[0]?.onHand;
    })
    .toBe(7);
  await expectNoOverflow(page);
});

test('K01-S04 AC10: staff see Kho and its three numbers, with no Nhập tồn đầu', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(120_000);
  const { workspaceId, base } = await ownerWorkspace(page, 'Tiệm xem tồn');
  const product = await productWithVariants(page, base, 'Nước suối', [
    'Chai',
    'Bình',
  ]);
  const variantId = product.variantIds[0];
  if (!variantId) throw new Error('Missing variant');
  const name = product.names[variantId] ?? '';
  await command(page, base, 'inventory.set_opening_stock', {
    variantId,
    quantity: 10,
  });

  const { staff, context } = await joinStaff(page, browser, base);
  try {
    await staff.goto(`/w/${workspaceId}`);
    await openNav(staff, vi['inventory.module.label']);
    await expect(
      staff.getByRole('heading', {
        level: 1,
        name: vi['inventory.module.label'],
        exact: true,
      }),
    ).toBeVisible();
    const row = staff.locator('.collection-row').filter({ hasText: name });
    await expect(row).toHaveCount(1);
    await expect(row.locator('.num-value')).toHaveText(['10', '0', '10']);
    await expectNoOverflow(staff);
    await staff.screenshot({
      path: info.outputPath(`inventory-staff-${info.project.name}.png`),
      fullPage: true,
    });

    // The variant page is readable, without the Nhập tồn đầu command.
    await staff.goto(
      `/w/${workspaceId}/collections/catalog.variant/${variantId}`,
    );
    await expect(
      staff.getByRole('heading', { level: 1, name, exact: true }),
    ).toBeVisible();
    await expect(
      staff.getByRole('button', {
        name: vi['inventory.opening'],
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      staff.getByText(vi['inventory.opening'], { exact: true }),
    ).toHaveCount(0);

    // The stock detail offers neither Kiểm kho nor Cộng hoặc trừ to staff.
    await staff.goto(
      `/w/${workspaceId}/collections/inventory.stock_level/${variantId}`,
    );
    await expect(
      staff.getByRole('heading', { level: 1, name, exact: true }),
    ).toBeVisible();
    for (const label of [vi['inventory.count'], vi['inventory.adjust.delta']]) {
      await expect(
        staff.getByRole('button', { name: label, exact: true }),
      ).toHaveCount(0);
      await expect(staff.getByText(label, { exact: true })).toHaveCount(0);
    }
    await expect(
      staff.getByRole('button', { name: vi['admin.page_more'], exact: true }),
    ).toHaveCount(0);

    // The command is refused for staff over the API too.
    const refused = await staff.request.post(`${base}/commands`, {
      headers: jsonHeaders,
      data: {
        idempotencyKey: crypto.randomUUID(),
        commands: [
          {
            name: 'inventory.set_opening_stock',
            input: { variantId, quantity: 1 },
          },
        ],
      },
    });
    expect((await refused.json()) as { code?: string }).toMatchObject({
      status: 'rejected',
      code: 'workspace.forbidden',
    });
  } finally {
    await context.close();
  }
});

// The kit manifest declares modules in flows/K01.md order (Sản phẩm, Kho,
// Liên hệ, Công việc), but the admin sidebar follows registry.list() (the
// composition order) instead of the kit manifest; ordering it by kit needs
// platform/admin changes outside K01-S04-T06.
test.fixme('K01-S04: sidebar orders the kit modules as Sản phẩm, Kho, Liên hệ, Công việc', async ({
  page,
}) => {
  const { workspaceId } = await ownerWorkspace(page, 'Tiệm thứ tự');
  await page.goto(`/w/${workspaceId}`);
  await showNav(page);
  await expect(
    navigation(page).getByRole('button', {
      name: vi['catalog.product'],
      exact: true,
    }),
  ).toBeVisible();
  const labels = (
    await navigation(page).getByRole('button').allTextContents()
  ).map((text) => text.trim());
  const order = [
    vi['catalog.product'],
    vi['inventory.module.label'],
    vi['contacts.module.label'],
    vi['tasks.module.label'],
  ];
  const positions = order.map((label) => labels.indexOf(label));
  expect(positions.every((position) => position >= 0)).toBe(true);
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
});
