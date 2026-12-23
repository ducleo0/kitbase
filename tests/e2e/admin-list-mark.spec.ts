import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';

// Bug #187: named-filter mark must stay visible whatever the column count.
const id = '00000000-0000-4000-8000-000000000187';
const email = 'mark@example.com';
const workspace = { id, name: 'Mark fixture' };

for (const count of [1, 3, 6]) {
  for (const size of [
    { width: 360, height: 740 },
    { width: 800, height: 900 },
    { width: 1280, height: 900 },
  ]) {
    test(`#187 mark visible with ${String(count)} columns at ${String(size.width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.route('**/api/auth/get-session', (route) =>
        route.fulfill({ json: { user: { id, email }, session: { id } } }),
      );
      await page.route('**/api/me', (route) =>
        route.fulfill({
          json: {
            email,
            workspaces: [{ ...workspace, role: 'owner' }],
            lastWorkspaceId: id,
          },
        }),
      );
      await page.route(`**/api/w/${id}/me`, (route) =>
        route.fulfill({ json: { workspace, role: 'owner', permissions: [] } }),
      );
      await page.route(`**/api/w/${id}/queries`, async (route) => {
        const query = z
          .object({ queries: z.array(z.object({ name: z.string() })) })
          .parse(route.request().postDataJSON()).queries[0];
        if (!query) throw new Error('Missing query');
        const fields = ['title', 'a', 'b', 'c', 'd', 'e'].slice(0, count);
        const data =
          query.name === 'platform.get_workspace_schema'
            ? {
                schemaHash: 'mark',
                modules: [
                  {
                    id: 'sample',
                    labelKey: 'admin.list',
                    screens: [],
                    views: [
                      {
                        entity: 'sample.record',
                        kind: 'list',
                        query: 'sample.list',
                        labelKey: 'admin.list',
                        titleField: 'title',
                        columns: fields.map((field) => ({
                          field,
                          kind: 'text',
                          labelKey: 'admin.list',
                        })),
                        namedFilters: {
                          overdue: {
                            labelKey: 'admin.demo.overdue',
                            filter: { title: { eq: 'x' } },
                            markRows: true,
                          },
                        },
                      },
                    ],
                  },
                ],
              }
            : {
                items: [
                  {
                    id: 'r1',
                    ...Object.fromEntries(fields.map((f) => [f, `v-${f}`])),
                    matches: ['overdue'],
                  },
                ],
                nextCursor: null,
              };
        await route.fulfill({ json: { results: [{ ok: true, data }] } });
      });
      await page.goto(`/w/${id}/collections/sample.record`);
      const mark = page
        .locator('.collection-row')
        .first()
        .getByText(`! ${vi['admin.demo.overdue']}`);
      await expect(mark).toBeVisible();
    });
  }
}
