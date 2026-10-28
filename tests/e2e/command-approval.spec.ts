import { expect, test } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { jsonHeaders, loginByUI, newEmail } from './auth-helpers.js';

test('C03-S04: authenticated draft approval requires review after drift, replays once and supports discard', async ({
  page,
}) => {
  await loginByUI(page, newEmail());
  await page
    .getByRole('textbox', {
      name: vi['workspace.create.name_label'],
      exact: true,
    })
    .fill('Doanh nghiệp bản nháp');
  await page
    .getByRole('button', { name: vi['workspace.create.submit'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: 'Doanh nghiệp bản nháp chưa có ứng dụng nào',
      exact: true,
    }),
  ).toBeVisible();
  const workspace = /\/w\/([^/]+)/.exec(page.url())?.[1];
  if (!workspace) throw new Error('Missing workspace');
  const base = `/api/w/${workspace}`;
  const createDraft = async (name: string) => {
    const response = await page.request.post(`${base}/commands/dry-run`, {
      headers: jsonHeaders,
      data: {
        commands: [{ name: 'identity.rename_workspace', input: { name } }],
        idempotencyKey: crypto.randomUUID(),
      },
    });
    expect(response.ok()).toBe(true);
    const result = (await response.json()) as { id: string; status: string };
    expect(result.status).toBe('draft');
    return result.id;
  };
  const post = (id: string, action: string) =>
    page.request.post(`${base}/changesets/${id}/${action}`, {
      headers: jsonHeaders,
    });
  const id = await createDraft('Tên đã duyệt');
  const before = await page.request.get(`${base}/me`);
  expect(await before.json()).toMatchObject({
    workspace: { name: 'Doanh nghiệp bản nháp' },
  });
  const direct = await page.request.post(`${base}/commands`, {
    headers: jsonHeaders,
    data: {
      commands: [
        {
          name: 'identity.rename_workspace',
          input: { name: 'Tên vừa cập nhật' },
        },
      ],
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(direct.ok()).toBe(true);
  const drift = await post(id, 'apply');
  expect(drift.ok()).toBe(true);
  const replacement = (await drift.json()) as {
    status: string;
    changeSet: { id: string };
  };
  expect(replacement.status).toBe('needs_reapproval');
  const stale = await post(id, 'apply');
  expect(await stale.json()).toMatchObject({
    status: 'rejected',
    code: 'command.draft_superseded',
  });
  const applied = await post(replacement.changeSet.id, 'apply');
  expect(applied.ok()).toBe(true);
  const result = (await applied.json()) as { status: string; runId: string };
  expect(result.status).toBe('applied');
  const replay = await post(replacement.changeSet.id, 'apply');
  expect(replay.headers()['idempotent-replay']).toBe('true');
  expect(await replay.json()).toMatchObject({
    runId: result.runId,
    status: 'applied',
    replayed: true,
  });
  await page.reload();
  await expect(
    page.getByRole('heading', {
      name: 'Tên đã duyệt chưa có ứng dụng nào',
      exact: true,
    }),
  ).toBeVisible();
  const discarded = await createDraft('Tên bị bỏ');
  expect(await (await post(discarded, 'discard')).json()).toEqual({
    status: 'discarded',
  });
  expect(await (await post(discarded, 'apply')).json()).toMatchObject({
    status: 'rejected',
    code: 'command.draft_discarded',
  });
  expect(await (await page.request.get(`${base}/me`)).json()).toMatchObject({
    workspace: { name: 'Tên đã duyệt' },
  });
});
