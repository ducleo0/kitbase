import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { jsonHeaders, loginByUI, newEmail, origin } from './auth-helpers.js';

async function createWorkspace(page: Page, name: string) {
  await loginByUI(page, newEmail());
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
  const id = /\/w\/([^/]+)/.exec(page.url())?.[1];
  if (!id) throw new Error('Missing tenant fixture');
  return { page, id, name };
}

test('C01-S09 T7/AC2: isolated real sessions cannot read or mutate each other through workspace URLs and APIs', async ({
  page,
  browser,
}) => {
  const otherContext = await browser.newContext({ baseURL: origin });
  try {
    const a = await createWorkspace(page, 'Doanh nghiệp A · bí mật 🥐');
    const b = await createWorkspace(
      await otherContext.newPage(),
      'Doanh nghiệp B · riêng tư 🌿',
    );
    expect(a.id).not.toBe(b.id);

    for (const [attacker, victim] of [
      [a, b],
      [b, a],
    ] as const) {
      const ownBefore = await attacker.page.request.get('/api/me');
      expect(ownBefore.status()).toBe(200);
      const overview = (await ownBefore.json()) as {
        workspaces: { id: string; name: string }[];
      };
      expect(overview.workspaces).toEqual([
        expect.objectContaining({ id: attacker.id, name: attacker.name }),
      ]);
      const before = await victim.page.request.get(`/api/w/${victim.id}/me`);
      expect(before.status()).toBe(200);
      const victimContext: unknown = await before.json();

      // These are all currently implemented workspace routes. The contract
      // catalog also enumerates Hono routes and fails when a new route is added.
      const read = await attacker.page.request.get(`/api/w/${victim.id}/me`);
      expect(read.status()).toBe(404);
      expect(await read.json()).toEqual({ code: 'NOT_FOUND' });
      for (const name of [
        'identity.rename_workspace',
        'identity.create_workspace',
      ]) {
        const write = await attacker.page.request.post(
          `/api/w/${victim.id}/commands`,
          {
            headers: jsonHeaders,
            data: {
              idempotencyKey: randomUUID(),
              commands: [{ name, input: { name: 'Đã bị đổi trái phép' } }],
            },
          },
        );
        expect(write.status()).toBe(404);
        expect(await write.json()).toEqual({ code: 'NOT_FOUND' });
      }
      const remember = await attacker.page.request.put(
        '/api/me/last-workspace',
        { headers: jsonHeaders, data: { workspaceId: victim.id } },
      );
      expect(remember.status()).toBe(404);
      expect(await remember.json()).toEqual({ code: 'NOT_FOUND' });

      // There is no workspace-delete API yet; a guessed route must still pass
      // membership checks before dispatch and must not expose tenant details.
      const remove = await attacker.page.request.delete(
        `/api/w/${victim.id}/commands`,
        { headers: jsonHeaders, data: {} },
      );
      expect(remove.status()).toBe(404);
      expect(await remove.json()).toEqual({ code: 'NOT_FOUND' });

      for (const suffix of ['', '/settings']) {
        const denied = attacker.page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === `/api/w/${victim.id}/me`,
        );
        await attacker.page.goto(`/w/${victim.id}${suffix}`);
        expect((await denied).status()).toBe(404);
        await expect(
          attacker.page.getByRole('button', {
            name: vi['common.retry'],
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          attacker.page.getByText(victim.name, { exact: false }),
        ).toHaveCount(0);
        await expect(attacker.page.getByRole('textbox')).toHaveCount(0);
      }
      const after = await victim.page.request.get(`/api/w/${victim.id}/me`);
      expect(after.status()).toBe(200);
      expect(await after.json()).toEqual(victimContext);
      const ownAfter = await attacker.page.request.get('/api/me');
      expect(ownAfter.status()).toBe(200);
      expect(await ownAfter.json()).toEqual(overview);
    }
    // Webhook tokens and website domains arrive in C04/C11; no such ingress
    // exists in C01, so their ADR-003 T7 cases must be added with those epics.
  } finally {
    await otherContext.close();
  }
});
