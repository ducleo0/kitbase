import { expect, test } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { jsonHeaders, loginByUI, newEmail } from './auth-helpers.js';

test('C03-S05: authenticated undo restores workspace after approval and links both runs', async ({
  page,
}) => {
  await loginByUI(page, newEmail());
  await page
    .getByRole('textbox', {
      name: vi['workspace.create.name_label'],
      exact: true,
    })
    .fill('Doanh nghiệp hoàn tác');
  await page
    .getByRole('button', { name: vi['workspace.create.submit'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: 'Doanh nghiệp hoàn tác chưa có ứng dụng nào',
      exact: true,
    }),
  ).toBeVisible();
  const workspace = /\/w\/([^/]+)/.exec(page.url())?.[1];
  if (!workspace) throw new Error('Missing workspace');
  const base = `/api/w/${workspace}`;
  const response = await page.request.post(`${base}/commands`, {
    headers: jsonHeaders,
    data: {
      commands: [
        { name: 'identity.rename_workspace', input: { name: 'Tên vừa đổi' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(response.ok()).toBe(true);
  const original = (await response.json()) as { runId: string };
  const undo = await page.request.post(`${base}/runs/${original.runId}/undo`, {
    headers: jsonHeaders,
  });
  expect(undo.ok()).toBe(true);
  const draft = (await undo.json()) as { id: string; status: string };
  expect(draft.status).toBe('draft');
  expect(await (await page.request.get(`${base}/me`)).json()).toMatchObject({
    workspace: { name: 'Tên vừa đổi' },
  });
  const approve = await page.request.post(
    `${base}/changesets/${draft.id}/apply`,
    { headers: jsonHeaders },
  );
  expect(approve.ok()).toBe(true);
  const applied = (await approve.json()) as { runId: string; status: string };
  expect(applied.status).toBe('applied');
  expect(
    await (await page.request.get(`${base}/runs/${original.runId}`)).json(),
  ).toMatchObject({ undone_by_run_id: applied.runId });
  expect(
    await (await page.request.get(`${base}/runs/${applied.runId}`)).json(),
  ).toMatchObject({ undo_of_run_id: original.runId });
  expect(
    await (
      await page.request.post(`${base}/runs/${original.runId}/undo`, {
        headers: jsonHeaders,
      })
    ).json(),
  ).toMatchObject({ status: 'applied', runId: applied.runId, replayed: true });
  await page.reload();
  await expect(
    page.getByRole('heading', {
      name: 'Doanh nghiệp hoàn tác chưa có ứng dụng nào',
      exact: true,
    }),
  ).toBeVisible();
});
