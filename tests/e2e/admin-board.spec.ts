// C05-S11: generated board on a neutral fixture module. The API is faked at
// the HTTP boundary; the read batch, transition command, stale source, optional
// edge, permissions and undo run on Postgres in
// tests/contract/admin-board-commands.test.ts.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { expectNoOverflow } from './auth-helpers.js';

const workspaceId = '00000000-0000-4000-8000-000000000011';
const longName = 'Gọi lại báo giá cho khách có tên rất dài '.repeat(4).trim();
const recordId = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;

type Scenario = 'ok' | 'slow' | 'offline' | 'stale' | 'forbidden';
interface Fake {
  scenario: Scenario;
  canEdit: boolean;
  reads: { name: string; input: Record<string, unknown> }[][];
  commands: { name: string; input: Record<string, unknown>; key: string }[];
  records: { id: string; name: string; status: string; overdue: boolean }[];
  last?: { id: string; from: string };
  /** Holds board reads so a move can start while one is in flight. */
  readDelay?: number;
  /** Board reads answered so far. */
  answered: number;
}
const column = (field: string, kind: string, extra = {}) => ({
  field,
  kind,
  labelKey: `admin.demo.${field}`,
  ...extra,
});
const labels = {
  todo: 'admin.demo.todo',
  doing: 'admin.demo.doing',
  done: 'admin.demo.done',
} as const;
const edge = (from: string, to: string) => ({
  from,
  to,
  command: 'sample.change_status',
  idInput: 'recordId',
  toInput: 'status',
  expectedFromInput: 'expectedStatus',
});

async function fake(page: Page, records?: Fake['records']): Promise<Fake> {
  const state: Fake = {
    scenario: 'ok',
    canEdit: true,
    reads: [],
    answered: 0,
    commands: [],
    records: records ?? [
      ...Array.from({ length: 25 }, (_, index) => ({
        id: recordId(index + 1),
        name: `Việc ${String(index + 1).padStart(2, '0')}`,
        status: 'todo',
        overdue: index === 0,
      })),
      { id: recordId(99), name: longName, status: 'doing', overdue: false },
    ],
  };
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: workspaceId, email: 'board@example.test' },
        session: { id: 'board-fixture' },
      },
    }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email: 'board@example.test',
        workspaces: [{ id: workspaceId, name: 'Bảng thử', role: 'owner' }],
        lastWorkspaceId: workspaceId,
      },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/me`, (route) =>
    route.fulfill({
      json: {
        workspace: { id: workspaceId, name: 'Bảng thử' },
        role: 'owner',
        permissions: [],
      },
    }),
  );
  const shared = {
    entity: 'sample.record',
    labelKey: 'admin.demo.items',
    query: 'sample.records',
    titleField: 'name',
    search: true,
    namedFilters: {
      overdue: {
        labelKey: 'admin.demo.overdue',
        filter: { overdue: { eq: 'yes' } },
        markRows: true,
      },
    },
    filters: [
      column('status', 'enum', { enumLabels: labels }),
      column('person', 'member'),
    ],
  };
  const views = () => [
    {
      ...shared,
      kind: 'list',
      columns: [
        column('name', 'text'),
        column('status', 'enum', { enumLabels: labels }),
      ],
    },
    { ...shared, kind: 'detail', columns: [column('name', 'text')] },
    {
      ...shared,
      kind: 'kanban',
      columns: [
        column('name', 'text'),
        column('status', 'enum', { enumLabels: labels }),
      ],
      board: {
        field: 'status',
        columns: Object.entries(labels).map(([value, labelKey]) => ({
          value,
          labelKey,
        })),
        // todo → done is not declared: the menu omits it and drops refuse it.
        transitions: state.canEdit
          ? [
              edge('todo', 'doing'),
              edge('doing', 'todo'),
              edge('doing', 'done'),
            ]
          : [],
      },
    },
  ];
  await page.route(`**/api/w/${workspaceId}/queries`, async (route) => {
    const { queries } = z
      .object({
        queries: z.array(
          z.object({
            name: z.string(),
            input: z.record(z.string(), z.unknown()),
          }),
        ),
      })
      .parse(route.request().postDataJSON());
    if (queries[0]?.name === 'platform.get_workspace_schema')
      return route.fulfill({
        json: {
          results: [
            {
              ok: true,
              data: {
                schemaHash: `board-${String(state.canEdit)}`,
                modules: [
                  {
                    id: 'sample',
                    labelKey: 'admin.demo.items',
                    screens: [],
                    views: views(),
                  },
                ],
              },
            },
          ],
        },
      });
    state.reads.push(queries);
    // Answer with the data as it was when the read was asked.
    const snapshot = state.records.map((record) => ({ ...record }));
    if (state.readDelay)
      await new Promise((resolve) => setTimeout(resolve, state.readDelay));
    state.answered += 1;
    return route.fulfill({
      json: {
        results: queries.map(({ input }) => {
          const filter = z
            .record(
              z.string(),
              z.object({ eq: z.string(), in: z.array(z.string()) }).partial(),
            )
            .parse(input.filter ?? {});
          const term =
            typeof input.q === 'string' ? input.q.toLowerCase() : undefined;
          const matching = snapshot.filter(
            (record) =>
              (!filter.status?.eq || record.status === filter.status.eq) &&
              (!filter.status?.in ||
                filter.status.in.includes(record.status)) &&
              (!term || record.name.toLowerCase().includes(term)) &&
              (input.namedFilter !== 'overdue' || record.overdue),
          );
          const limit = Number(input.limit ?? 25);
          const start = Number(input.cursor ?? 0);
          const items = matching.slice(start, start + limit).map((record) => ({
            id: record.id,
            name: record.name,
            status: record.status,
            matches: record.overdue ? ['overdue'] : [],
          }));
          const include = z
            .object({ countsBy: z.string().optional() })
            .parse(input.include ?? {});
          return {
            ok: true,
            data: {
              items,
              nextCursor:
                start + limit < matching.length ? String(start + limit) : null,
              ...(include.countsBy
                ? {
                    counts: ['todo', 'doing', 'done']
                      .map((value) => ({
                        value,
                        count: matching.filter((r) => r.status === value)
                          .length,
                        capped: false,
                      }))
                      .filter((entry) => entry.count > 0),
                  }
                : {}),
            },
          };
        }),
      },
    });
  });
  await page.route(`**/api/w/${workspaceId}/commands`, async (route) => {
    const body = z
      .object({
        commands: z.array(
          z.object({
            name: z.string(),
            input: z.record(z.string(), z.unknown()),
          }),
        ),
        idempotencyKey: z.string(),
      })
      .parse(route.request().postDataJSON());
    const call = body.commands[0];
    if (!call) throw new Error('missing call');
    state.commands.push({ ...call, key: body.idempotencyKey });
    if (state.scenario === 'offline')
      return route.abort('internetdisconnected');
    if (state.scenario === 'stale' || state.scenario === 'forbidden')
      return route.fulfill({
        status: 400,
        json: {
          status: 'rejected',
          code:
            state.scenario === 'stale'
              ? 'sample.stale_status'
              : 'workspace.forbidden',
        },
      });
    if (state.scenario === 'slow')
      await new Promise((resolve) => setTimeout(resolve, 800));
    const record = state.records.find((r) => r.id === call.input.recordId);
    if (record) {
      state.last = { id: record.id, from: record.status };
      record.status = String(call.input.status);
    }
    return route.fulfill({
      json: {
        status: 'applied',
        runId: '00000000-0000-4000-8000-000000000500',
        outputs: [{ recordId: call.input.recordId }],
      },
    });
  });
  await page.route(`**/api/w/${workspaceId}/runs/*/undo`, (route) =>
    route.fulfill({
      json: { id: '00000000-0000-4000-8000-000000000600', status: 'draft' },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/changesets/*/apply`, (route) => {
    const record = state.records.find((r) => r.id === state.last?.id);
    if (record && state.last) record.status = state.last.from;
    return route.fulfill({
      json: {
        status: 'applied',
        runId: '00000000-0000-4000-8000-000000000601',
        outputs: [],
      },
    });
  });
  return state;
}

const columnOf = (page: Page, value: string) =>
  page.locator(`.board-column[data-state="${value}"]`);
const cards = (page: Page, value: string) =>
  columnOf(page, value).locator('.board-card');
const cardNamed = (page: Page, name: string) =>
  page.locator('.board-card').filter({
    has: page.getByRole('button', { name, exact: true }),
  });
const moveButton = (page: Page, value: string, name: string) =>
  columnOf(page, value).getByRole('button', {
    name: `${vi['admin.change_state']}: ${name}`,
  });
const heading = (page: Page, value: keyof typeof labels, count: number) =>
  expect(columnOf(page, value).getByRole('heading')).toHaveText(
    `${vi[labels[value]]} ${String(count)}`,
  );
async function openBoard(page: Page, state: Fake) {
  await page.goto(`/w/${workspaceId}/collections/sample.record`);
  await expect(page.locator('.collection-row')).toHaveCount(25);
  // Count only what the board itself reads.
  state.reads.length = 0;
  await page
    .getByRole('button', { name: vi['admin.board'], exact: true })
    .click();
  await expect(page).toHaveURL(/\/collections\/sample\.record\/board$/);
  await expect(cards(page, 'todo')).toHaveCount(20);
}
const desktopOnly = (name: string) => {
  test.skip(name === 'mobile', 'Drag and drop is the desktop path (AC2)');
};

test('C05-S11 board: columns in order, counts, one read, more per column, empty column, shared filters', async ({
  page,
}) => {
  const state = await fake(page);
  await openBoard(page, state);
  // AC1: declared order, label + count, one request for the whole screen.
  await expect(page.locator('.board-column h2')).toHaveCount(3);
  expect(
    await page
      .locator('.board-column')
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute('data-state')),
      ),
  ).toEqual(['todo', 'doing', 'done']);
  await heading(page, 'todo', 25);
  await heading(page, 'doing', 1);
  await heading(page, 'done', 0);
  expect(state.reads).toHaveLength(1);
  const [count, ...columns] = state.reads[0] ?? [];
  expect(count?.input).toMatchObject({ include: { countsBy: 'status' } });
  expect(columns.map((query) => query.input)).toEqual(
    ['todo', 'doing', 'done'].map((value) =>
      expect.objectContaining({
        limit: 20,
        filter: { status: { in: [value] } },
      }),
    ),
  );
  // Xem thêm loads only that column.
  await columnOf(page, 'todo')
    .getByRole('button', { name: vi['admin.more'], exact: true })
    .click();
  await expect(cards(page, 'todo')).toHaveCount(25);
  expect(state.reads.at(-1)).toEqual([
    expect.objectContaining({
      input: expect.objectContaining({
        cursor: '20',
        filter: { status: { in: ['todo'] } },
      }),
    }),
  ]);
  await expect(
    columnOf(page, 'todo').getByRole('button', { name: vi['admin.more'] }),
  ).toHaveCount(0);
  // AC6: empty column is dashed, without fill.
  const empty = columnOf(page, 'done').getByText(vi['admin.column_empty']);
  await expect(empty).toBeVisible();
  expect(
    await empty.evaluate((node) => {
      const style = getComputedStyle(node);
      return [style.borderTopStyle, style.backgroundColor];
    }),
  ).toEqual(['dashed', 'rgba(0, 0, 0, 0)']);
  // AC6: search and named filter apply to every column in one request.
  const before = state.reads.length;
  await page.getByRole('textbox', { name: vi['admin.search'] }).fill('việc 0');
  await heading(page, 'todo', 9);
  await heading(page, 'doing', 0);
  expect(state.reads.length).toBe(before + 1);
  expect(state.reads.at(-1)?.every((query) => query.input.q === 'việc 0')).toBe(
    true,
  );
  await page
    .getByRole('button', { name: vi['admin.demo.overdue'], exact: true })
    .click();
  await heading(page, 'todo', 1);
  expect(
    state.reads.at(-1)?.every((query) => query.input.namedFilter === 'overdue'),
  ).toBe(true);
  await expect(
    cards(page, 'todo').getByText(`! ${vi['admin.demo.overdue']}`),
  ).toBeVisible();
  // The list keeps the same conditions when the owner switches back.
  await page
    .getByRole('button', { name: vi['admin.list'], exact: true })
    .click();
  // T3: the restored view is back on the URL (the search term is not).
  await expect(page).toHaveURL(/\/collections\/sample\.record\?view=overdue$/);
  await expect(
    page.getByRole('textbox', { name: vi['admin.search'] }),
  ).toHaveValue('việc 0');
});

test('C05-S11 desktop drag: allowed move is immediate with undo; a forbidden column refuses with a reason', async ({
  page,
}, info) => {
  desktopOnly(info.project.name);
  const state = await fake(page);
  await openBoard(page, state);
  // AC3: todo → done is not declared; nothing is sent, the reason is shown.
  await cardNamed(page, 'Việc 02').dragTo(columnOf(page, 'done'));
  await expect(page.getByRole('alert')).toHaveText(
    new RegExp(vi['admin.transition_denied']),
  );
  expect(state.commands).toEqual([]);
  await heading(page, 'done', 0);
  // AC2: the card moves before the server answers (KTT7).
  state.scenario = 'slow';
  await cardNamed(page, 'Việc 02').dragTo(columnOf(page, 'doing'));
  await expect(
    columnOf(page, 'doing').getByRole('button', {
      name: 'Việc 02',
      exact: true,
    }),
  ).toBeVisible();
  await heading(page, 'todo', 24);
  await heading(page, 'doing', 2);
  expect(state.commands[0]).toMatchObject({
    name: 'sample.change_status',
    input: {
      recordId: recordId(2),
      status: 'doing',
      expectedStatus: 'todo',
    },
  });
  const toast = page
    .getByRole('status')
    .filter({ hasText: vi['admin.changed'] });
  await expect(toast).toBeVisible();
  await toast.getByRole('button', { name: vi['admin.undo'] }).click();
  await expect(
    page.getByRole('status').filter({ hasText: vi['admin.undone'] }),
  ).toBeVisible();
  await heading(page, 'todo', 25);
  await heading(page, 'doing', 1);
});

test('C05-S11 failed moves go back with a reason and retry; retry after a lost answer reuses the key', async ({
  page,
}) => {
  const state = await fake(page);
  await openBoard(page, state);
  const menuMove = async (name: string, target: string) => {
    await cardNamed(page, name)
      .getByRole('button', { name: `${vi['admin.change_state']}: ${name}` })
      .click();
    await page.getByRole('option', { name: target, exact: true }).click();
  };
  // AC4: network loss → back to the old column, reason, retry.
  state.scenario = 'offline';
  await menuMove('Việc 03', vi['admin.demo.doing']);
  const alert = page.getByRole('alert');
  await expect(alert).toContainText(vi['admin.change_error']);
  await expect(
    columnOf(page, 'todo').getByRole('button', {
      name: 'Việc 03',
      exact: true,
    }),
  ).toBeVisible();
  await heading(page, 'todo', 25);
  await heading(page, 'doing', 1);
  // Design (Board/state menu): focus stays on the card after it goes back.
  await expect(moveButton(page, 'todo', 'Việc 03')).toBeFocused();
  state.scenario = 'ok';
  await alert.getByRole('button', { name: vi['common.retry'] }).click();
  await expect(
    columnOf(page, 'doing').getByRole('button', {
      name: 'Việc 03',
      exact: true,
    }),
  ).toBeVisible();
  // The retry button leaves with the toast; focus follows the card.
  await expect(moveButton(page, 'doing', 'Việc 03')).toBeFocused();
  expect(state.commands).toHaveLength(2);
  expect(state.commands[1]?.key).toBe(state.commands[0]?.key);
  // Someone else changed it first: the module's rejection, nothing moves.
  state.scenario = 'stale';
  await menuMove('Việc 04', vi['admin.demo.doing']);
  await expect(page.getByRole('alert')).toContainText(vi['admin.change_error']);
  await expect(
    columnOf(page, 'todo').getByRole('button', {
      name: 'Việc 04',
      exact: true,
    }),
  ).toBeVisible();
  expect(state.records.find((r) => r.name === 'Việc 04')?.status).toBe('todo');
  await expect(moveButton(page, 'todo', 'Việc 04')).toBeFocused();
  // Permission lost meanwhile.
  state.scenario = 'forbidden';
  await page
    .getByRole('alert')
    .getByRole('button', { name: vi['common.close'] })
    .click();
  await menuMove('Việc 05', vi['admin.demo.doing']);
  await expect(page.getByRole('alert')).toContainText(
    vi['workspace.forbidden.title'],
  );
  await expect(
    columnOf(page, 'todo').getByRole('button', {
      name: 'Việc 05',
      exact: true,
    }),
  ).toBeVisible();
});

test('C05-S11 a read already in flight does not put a moved card back', async ({
  page,
}) => {
  const state = await fake(page);
  await openBoard(page, state);
  // Record every count the "doing" column shows from here on.
  await columnOf(page, 'doing')
    .getByRole('heading')
    .evaluate((node) => {
      const { dataset } = document.body;
      dataset.seen = node.textContent;
      new MutationObserver(() => {
        dataset.seen = `${dataset.seen ?? ''}|${node.textContent}`;
      }).observe(node, { subtree: true, childList: true, characterData: true });
    });
  // A refresh reads the old state and answers while the move is pending.
  state.readDelay = 300;
  state.scenario = 'slow';
  const stale = state.answered + 1;
  const reads = state.reads.length;
  await page
    .getByRole('button', { name: vi['admin.refresh'], exact: true })
    .click();
  await expect.poll(() => state.reads.length).toBe(reads + 1);
  state.readDelay = 0;
  await moveButton(page, 'todo', 'Việc 07').click();
  await page
    .getByRole('option', { name: vi['admin.demo.doing'], exact: true })
    .click();
  await expect.poll(() => state.answered).toBeGreaterThanOrEqual(stale);
  await expect(
    page.getByRole('status').filter({ hasText: vi['admin.changed'] }),
  ).toBeVisible();
  await heading(page, 'doing', 2);
  await heading(page, 'todo', 24);
  // Once moved, the card never went back to its old column.
  const one = `${vi['admin.demo.doing']} 1`;
  const two = `${vi['admin.demo.doing']} 2`;
  const seen = (
    (await page.evaluate(() => document.body.dataset.seen)) ?? ''
  ).split('|');
  expect(seen).toContain(two);
  expect(seen.slice(seen.indexOf(two))).not.toContain(one);
});

test('C05-S11 menu offers only allowed states; a reader has no menu and no drag', async ({
  page,
}) => {
  const state = await fake(page);
  await openBoard(page, state);
  await cardNamed(page, 'Việc 06')
    .getByRole('button', { name: `${vi['admin.change_state']}: Việc 06` })
    .click();
  const options = page.getByRole('option');
  await expect(options).toHaveText([vi['admin.demo.doing']]);
  // KO11: the first allowed state is focused.
  await expect(options.first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(moveButton(page, 'todo', 'Việc 06')).toBeFocused();
  // Keyboard move: focus stays on the card's button in its new column,
  // also after the board reloads from the server.
  const reads = state.reads.length;
  await page.keyboard.press('Enter');
  await expect(options.first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(options).toHaveCount(0);
  await expect(moveButton(page, 'doing', 'Việc 06')).toBeFocused();
  await expect.poll(() => state.reads.length).toBeGreaterThan(reads);
  await heading(page, 'doing', 2);
  await expect(moveButton(page, 'doing', 'Việc 06')).toBeFocused();
  // AC5: reader.
  state.canEdit = false;
  await page.reload();
  await expect(cards(page, 'todo')).toHaveCount(20);
  await expect(
    page.getByRole('button', { name: new RegExp(vi['admin.change_state']) }),
  ).toHaveCount(0);
  expect(
    await page
      .locator('.board-card')
      .evaluateAll((nodes) =>
        nodes.every((node) => node.getAttribute('draggable') === 'false'),
      ),
  ).toBe(true);
});

test('C05-S11 at 360px each column is nearly full width with snap scroll inside; menu moves a card', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const state = await fake(page);
  await openBoard(page, state);
  const scroller = page.locator('.board-scroll');
  const box = await columnOf(page, 'todo').boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(360 * 0.75);
  expect(box?.width ?? 0).toBeLessThan(360);
  expect(
    await scroller.evaluate((node) => ({
      snap: getComputedStyle(node).scrollSnapType,
      scrolls: node.scrollWidth > node.clientWidth,
      align: getComputedStyle(node.querySelector('.board-column') ?? node)
        .scrollSnapAlign,
    })),
  ).toEqual({ snap: 'x mandatory', scrolls: true, align: 'start' });
  await expectNoOverflow(page);
  // Long names wrap inside the card instead of widening it.
  const long = columnOf(page, 'doing').locator('.board-card');
  await long.scrollIntoViewIfNeeded();
  await expectInside(long, columnOf(page, 'doing'));
  await page.screenshot({
    path: info.outputPath(`board-360-${info.project.name}.png`),
  });
  // AC2 on a phone: the menu path.
  await cardNamed(page, 'Việc 01')
    .getByRole('button', { name: `${vi['admin.change_state']}: Việc 01` })
    .click();
  await page
    .getByRole('option', { name: vi['admin.demo.doing'], exact: true })
    .click();
  await heading(page, 'doing', 2);
  expect(state.commands).toHaveLength(1);
  await expect(
    page.getByRole('status').filter({ hasText: vi['admin.changed'] }),
  ).toBeVisible();
  await expectNoOverflow(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`board-1280-${info.project.name}.png`),
  });
});

test('C05-S11 #197 one move in flight: the board locks, a second try is not lost, the first answer unlocks it', async ({
  page,
}, info) => {
  const state = await fake(page);
  await openBoard(page, state);
  const hold = await holdCommands(page);
  const first = moveButton(page, 'todo', 'Việc 01');
  await first.click();
  await page
    .getByRole('option', { name: vi['admin.demo.doing'], exact: true })
    .click();
  // The card moved at once; after 300ms the lock look shows.
  await heading(page, 'doing', 2);
  const saving = columnOf(page, 'doing')
    .getByRole('button', { name: new RegExp(vi['admin.saving']) })
    .first();
  await expect(saving).toHaveText(vi['admin.saving']);
  await expect(saving).toHaveAttribute('aria-disabled', 'true');
  await expect(saving).toBeFocused();
  await expect(cardNamed(page, 'Việc 01')).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('.board-live')).toHaveText(vi['admin.saving']);
  const other = moveButton(page, 'todo', 'Việc 02');
  await expect(other).toHaveAttribute('aria-disabled', 'true');
  await expect(other).toHaveAttribute('aria-describedby', 'board-saving');
  await expectNoOverflow(page);
  // A second try opens nothing and sends nothing.
  await other.click({ force: true });
  await other.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await expect(page.getByRole('option')).toHaveCount(0);
  await expect(other).toBeFocused();
  expect(hold.sent()).toBe(1);
  if (info.project.name !== 'mobile') {
    expect(
      await page
        .locator('.board-card')
        .evaluateAll((nodes) =>
          nodes.every((node) => node.getAttribute('draggable') !== 'true'),
        ),
    ).toBe(true);
    await cardNamed(page, 'Việc 02').dragTo(columnOf(page, 'doing'));
    expect(hold.sent()).toBe(1);
    await heading(page, 'todo', 24);
  }
  await hold.release();
  await expect(
    page.getByRole('status').filter({ hasText: vi['admin.changed'] }),
  ).toBeVisible();
  await expect(other).not.toHaveAttribute('aria-disabled', 'true');
  // The second move now works.
  await other.click();
  await page
    .getByRole('option', { name: vi['admin.demo.doing'], exact: true })
    .click();
  await expect.poll(() => state.commands.length).toBe(2);
  await heading(page, 'doing', 3);
});

test('C05-S11 #197 a failed move unlocks and keeps the old error path', async ({
  page,
}) => {
  const state = await fake(page);
  await openBoard(page, state);
  state.scenario = 'stale';
  const hold = await holdCommands(page);
  await moveButton(page, 'todo', 'Việc 03').click();
  await page
    .getByRole('option', { name: vi['admin.demo.doing'], exact: true })
    .click();
  await expect(moveButton(page, 'todo', 'Việc 04')).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await hold.release();
  await expect(page.getByRole('alert')).toContainText(vi['admin.change_error']);
  await expect(
    page.getByRole('alert').getByRole('button', { name: vi['common.retry'] }),
  ).toBeVisible();
  await heading(page, 'todo', 25);
  await expect(moveButton(page, 'todo', 'Việc 04')).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

/** Holds the next command answers until the returned function is called. */
async function holdCommands(page: Page) {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  let sent = 0;
  await page.route(`**/api/w/${workspaceId}/commands`, async (route) => {
    sent += 1;
    await gate;
    await route.fallback();
  });
  return {
    sent: () => sent,
    release: () => {
      open();
      return Promise.resolve();
    },
  };
}

async function expectInside(inner: Locator, outer: Locator) {
  const [a, b] = await Promise.all([inner.boundingBox(), outer.boundingBox()]);
  expect(a && b).toBeTruthy();
  if (!a || !b) return;
  expect(a.x).toBeGreaterThanOrEqual(b.x - 1);
  expect(a.x + a.width).toBeLessThanOrEqual(b.x + b.width + 1);
}
