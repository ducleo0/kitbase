import { tasksManifest } from '../../packages/modules/tasks/src/manifest.js';
import { expect, test } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { jsonHeaders, loginByUI, newEmail } from './auth-helpers.js';

test('C06-S02: owner installs tasks, approves creation, changes status and undoes through authenticated API', async ({
  page,
}) => {
  await loginByUI(page, newEmail());
  await page
    .getByRole('textbox', {
      name: vi['workspace.create.name_label'],
      exact: true,
    })
    .fill('Doanh nghiệp công việc');
  await page
    .getByRole('button', { name: vi['workspace.create.submit'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      name: 'Doanh nghiệp công việc chưa có ứng dụng nào',
      exact: true,
    }),
  ).toBeVisible();
  const workspace = /\/w\/([^/]+)/.exec(page.url())?.[1];
  if (!workspace) throw new Error('Missing workspace');
  const base = `/api/w/${workspace}`;
  const membersResponse = await page.request.get(`${base}/members`);
  expect(membersResponse.ok()).toBe(true);
  const members = (await membersResponse.json()) as {
    active: { memberId: string }[];
  };
  const assigneeMemberId = members.active[0]?.memberId;
  expect(assigneeMemberId).toBeTruthy();
  const draft = async (name: string, input: unknown) => {
    const response = await page.request.post(`${base}/commands/dry-run`, {
      headers: jsonHeaders,
      data: {
        commands: [{ name, input }],
        idempotencyKey: crypto.randomUUID(),
      },
    });
    expect(response.ok()).toBe(true);
    const result = (await response.json()) as { id: string; status: string };
    expect(result.status).toBe('draft');
    return result.id;
  };
  const apply = async (id: string) => {
    const response = await page.request.post(`${base}/changesets/${id}/apply`, {
      headers: jsonHeaders,
    });
    expect(response.ok()).toBe(true);
    const result = (await response.json()) as {
      status: string;
      runId: string;
      outputs: { taskId: string; contactId: string }[];
    };
    expect(result.status).toBe('applied');
    return result;
  };
  await apply(
    await draft('platform.install_module', {
      moduleId: 'tasks',
      version: tasksManifest.version,
    }),
  );
  const contact = await apply(
    await draft('contacts.create_contact', { name: 'Khách của công việc' }),
  );
  const contactId = contact.outputs[0]?.contactId;
  const created = await apply(
    await draft('tasks.create_task', {
      title: 'Gọi khách',
      note: 'Hẹn gọi lại',
      dueDate: '2024-02-29',
      assigneeMemberId,
      contactId,
    }),
  );
  const taskId = created.outputs[0]?.taskId;
  expect(taskId).toBeTruthy();
  const lookup = await page.request.post(`${base}/queries`, {
    headers: jsonHeaders,
    data: {
      queries: [
        {
          name: 'tasks.list_tasks',
          input: { ids: [taskId], include: { refs: true } },
        },
      ],
    },
  });
  expect(lookup.ok()).toBe(true);
  expect(await lookup.json()).toMatchObject({
    results: [
      {
        ok: true,
        data: {
          items: [
            {
              id: taskId,
              contact_id: contactId,
              refs: {
                contact_id: {
                  id: contactId,
                  title: 'Khách của công việc',
                  hidden: false,
                },
              },
            },
          ],
        },
      },
    ],
  });
  // S06: the authenticated endpoint shares list, kanban and agent input.
  const filtered = await page.request.post(`${base}/queries`, {
    headers: jsonHeaders,
    data: {
      queries: [
        {
          name: 'tasks.list_tasks',
          input: {
            filter: {
              status: { in: ['todo', 'doing'] },
              assignee_member_id: { me: true },
              contact_id: { eq: contactId },
              due_date: { lt: 'today' },
            },
            include: { total: true, countsBy: 'status', refs: true },
          },
        },
      ],
    },
  });
  expect(filtered.ok()).toBe(true);
  expect(await filtered.json()).toMatchObject({
    results: [
      {
        ok: true,
        data: {
          items: [
            {
              id: taskId,
              due_date: '2024-02-29',
              refs: {
                contact_id: { title: 'Khách của công việc' },
                assignee_member_id: { id: assigneeMemberId, hidden: false },
              },
            },
          ],
          nextCursor: null,
          total: { value: 1, capped: false },
          counts: [{ value: 'todo', count: 1, capped: false }],
        },
      },
    ],
  });
  const changed = await apply(
    await draft('tasks.change_task_status', { taskId, status: 'cancelled' }),
  );
  const rejectedId = await draft('tasks.change_task_status', {
    taskId,
    status: 'done',
  });
  const rejected = await page.request.post(
    `${base}/changesets/${rejectedId}/apply`,
    { headers: jsonHeaders },
  );
  expect(await rejected.json()).toMatchObject({
    status: 'rejected',
    code: 'tasks.transition_not_allowed',
  });
  const undo = await page.request.post(`${base}/runs/${changed.runId}/undo`, {
    headers: jsonHeaders,
  });
  expect(undo.ok()).toBe(true);
  const undoDraft = (await undo.json()) as { id: string; status: string };
  expect(undoDraft.status).toBe('draft');
  await apply(undoDraft.id);
  await apply(
    await draft('tasks.change_task_status', { taskId, status: 'doing' }),
  );
  await apply(
    await draft('tasks.update_task', { taskId, dueDate: null, note: null }),
  );
  const cleared = await apply(
    await draft('tasks.assign_task', { taskId, assigneeMemberId: null }),
  );
  const restoreAssignee = await page.request.post(
    `${base}/runs/${cleared.runId}/undo`,
    { headers: jsonHeaders },
  );
  expect(restoreAssignee.ok()).toBe(true);
  const restoreDraft = (await restoreAssignee.json()) as {
    id: string;
    status: string;
  };
  expect(restoreDraft.status).toBe('draft');
  await apply(restoreDraft.id);
  await apply(
    await draft('tasks.update_task', { taskId, assigneeMemberId: null }),
  );
});
