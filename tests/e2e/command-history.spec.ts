import { expect, test } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { jsonHeaders, loginByUI, newEmail } from './auth-helpers.js';

// Give this feature's browser/API client its own IP bucket instead of sharing
// the auth endpoint budget with every unrelated spec on the loopback server.
// The real limiter, OTP cooldown and all authentication assertions stay active.
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '198.51.100.33' } });

test('C03-S06: journal pages, safe before/after, draft and undo links, mobile layout', async ({
  page,
}, testInfo) => {
  await loginByUI(page, newEmail());
  const name = `Doanh nghiệp ${'dài '.repeat(10)}`.trim();
  await page
    .getByRole('textbox', {
      name: vi['workspace.create.name_label'],
      exact: true,
    })
    .fill(name);
  await page
    .getByRole('button', { name: vi['workspace.create.submit'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: `${name} chưa có ứng dụng nào`,
      exact: true,
    }),
  ).toBeVisible();
  const workspaceId = /\/w\/([^/]+)/.exec(page.url())?.[1];
  if (!workspaceId) throw new Error('Missing workspace');
  const base = `/api/w/${workspaceId}`;
  for (let i = 0; i < 21; i++) {
    const response = await page.request.post(`${base}/commands`, {
      headers: jsonHeaders,
      data: {
        commands: [
          {
            name: 'identity.rename_workspace',
            input: { name: `${name} ${String(i)}` },
          },
        ],
        idempotencyKey: crypto.randomUUID(),
      },
    });
    expect(response.ok()).toBe(true);
  }
  const preview = await page.request.post(`${base}/commands/dry-run`, {
    headers: jsonHeaders,
    data: {
      commands: [
        {
          name: 'identity.rename_workspace',
          input: { name: 'Tên sau khi duyệt' },
        },
      ],
      idempotencyKey: crypto.randomUUID(),
    },
  });
  const draft = (await preview.json()) as { id: string };
  const approved = await page.request.post(
    `${base}/changesets/${draft.id}/apply`,
    { headers: jsonHeaders },
  );
  const applied = (await approved.json()) as { runId: string };
  expect(approved.ok()).toBe(true);
  await page
    .getByRole('button', { name: vi['commands.nav.history'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: vi['commands.history.title'],
      exact: true,
    }),
  ).toBeVisible();
  const rows = page.locator('.history-row');
  await expect(rows).toHaveCount(20);
  const firstId = await rows.first().getAttribute('id');
  await page.route(
    `**/api/w/${workspaceId}/history?cursor=*`,
    async (route) => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: '{}',
      });
    },
  );
  await page
    .getByRole('button', { name: vi['commands.history.more'], exact: true })
    .click();
  await expect(page.getByRole('alert')).toHaveText(
    vi['commands.history.error_body'],
  );
  await expect(rows).toHaveCount(20);
  await page.unroute(`**/api/w/${workspaceId}/history?cursor=*`);
  await page
    .getByRole('button', { name: vi['commands.history.more'], exact: true })
    .click();
  await expect(rows).toHaveCount(23);
  await expect(rows.first()).toHaveAttribute('id', firstId ?? '');
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: vi['commands.history.more_done'] }),
  ).toBeVisible();
  await expect(rows.nth(20)).toBeFocused();
  expect(
    await rows.evaluateAll(
      (nodes) => new Set(nodes.map((node) => node.id)).size,
    ),
  ).toBe(23);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath(`history-${testInfo.project.name}.png`),
    fullPage: true,
  });
  await page
    .getByRole('button', {
      name: `${vi['commands.history.view']} ${applied.runId}`,
      exact: true,
    })
    .click();
  await expect(
    page.getByText('Tên sau khi duyệt', { exact: false }).last(),
  ).toBeVisible();
  await expect(page.locator('.history-field del')).toContainText(`${name} 20`);
  await page
    .getByRole('button', {
      name: vi['commands.history.draft_link'],
      exact: true,
    })
    .click();
  await expect(
    page.getByRole('heading', {
      name: vi['commands.draft.title'],
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator('.history-diff')).toContainText(
    'Tên sau khi duyệt',
  );
  await page
    .getByRole('button', { name: vi['commands.history.back'], exact: true })
    .click();
  await expect(rows).toHaveCount(23);
  const undo = await page.request.post(`${base}/runs/${applied.runId}/undo`, {
    headers: jsonHeaders,
  });
  const undoDraft = (await undo.json()) as { id: string };
  const undoApplied = await page.request.post(
    `${base}/changesets/${undoDraft.id}/apply`,
    { headers: jsonHeaders },
  );
  const undoRun = (await undoApplied.json()) as { runId: string };
  expect(undoApplied.ok()).toBe(true);
  await page.goto(`/w/${workspaceId}/history/${applied.runId}`);
  await page
    .getByRole('button', {
      name: vi['commands.history.view_undo'],
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(new RegExp(`/history/${undoRun.runId}$`));
  await page
    .getByRole('button', { name: vi['commands.undo.original'], exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`/history/${applied.runId}$`));
  await page.screenshot({
    path: testInfo.outputPath(`history-detail-${testInfo.project.name}.png`),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(
    (await page.request.get(`/api/w/${crypto.randomUUID()}/history`)).ok(),
  ).toBe(false);
});

test('C03-S06: distinct loading, empty, denied, missing and retry states', async ({
  page,
}) => {
  await loginByUI(page, newEmail());
  await page
    .getByRole('textbox', {
      name: vi['workspace.create.name_label'],
      exact: true,
    })
    .fill('Nhật ký trạng thái');
  await page
    .getByRole('button', { name: vi['workspace.create.submit'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: 'Nhật ký trạng thái chưa có ứng dụng nào',
      exact: true,
    }),
  ).toBeVisible();
  const workspaceId = /\/w\/([^/]+)/.exec(page.url())?.[1];
  if (!workspaceId) throw new Error('Missing workspace');
  let state = 200;
  let release = () => {};
  const loadingGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/api/w/${workspaceId}/history`, async (route) => {
    await loadingGate;
    await route.fulfill({
      status: state,
      contentType: 'application/json',
      body: JSON.stringify(
        state === 200 ? { runs: [], nextCursor: null } : { code: 'denied' },
      ),
    });
  });
  await page
    .getByRole('button', { name: vi['commands.nav.history'], exact: true })
    .click();
  await expect(
    page.getByRole('status').filter({ hasText: vi['common.loading'] }),
  ).toBeVisible();
  release();
  await expect(
    page.getByRole('heading', {
      name: vi['commands.history.empty'],
      exact: true,
    }),
  ).toBeVisible();
  for (const [status, key] of [
    [500, 'error'],
    [403, 'denied'],
  ] as const) {
    state = status;
    await page.reload();
    await expect(
      page.getByRole('heading', {
        name: vi[`commands.history.${key}`],
        exact: true,
      }),
    ).toBeVisible();
    if (status === 500) {
      state = 200;
      await page
        .getByRole('button', { name: vi['common.retry'], exact: true })
        .click();
      await expect(
        page.getByRole('heading', {
          name: vi['commands.history.empty'],
          exact: true,
        }),
      ).toBeVisible();
    }
  }
  await page.goto(`/w/${workspaceId}/history/${crypto.randomUUID()}`);
  await expect(
    page.getByRole('heading', {
      name: vi['commands.history.missing'],
      exact: true,
    }),
  ).toBeVisible();
});
