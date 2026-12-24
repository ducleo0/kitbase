import { expect, test } from '@playwright/test';

test.describe('C01-S00 foundation', () => {
  test('the running API serves a JSON health response', async ({ request }) => {
    const response = await request.get(
      `http://127.0.0.1:${process.env.E2E_API_PORT ?? '3001'}/healthz`,
    );

    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toMatch(/^application\/json\b/);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  test('the admin shell renders and reloads without browser errors or horizontal overflow', async ({
    page,
  }) => {
    const browserErrors: string[] = [];
    page.on('pageerror', (error) => browserErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') {
        browserErrors.push(`${message.type()}: ${message.text()}`);
      }
    });

    for (const navigation of ['open', 'reload'] as const) {
      await test.step(navigation, async () => {
        const response =
          navigation === 'open' ? await page.goto('/') : await page.reload();

        expect(response?.status()).toBe(200);
        await expect(page).toHaveTitle('Kitbase');
        await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
        const heading = page.getByRole('main').getByRole('heading', {
          level: 1,
          name: 'Đăng nhập Kitbase',
          exact: true,
        });
        await expect(heading).toBeVisible();
        await expect(heading).toBeInViewport();
        expect(
          await page.evaluate(
            () =>
              Math.max(
                document.documentElement.scrollWidth,
                document.body.scrollWidth,
              ) <= document.documentElement.clientWidth,
          ),
          'The admin shell must fit the configured desktop or mobile viewport',
        ).toBe(true);
        expect(
          browserErrors,
          'No page errors or console warnings/errors',
        ).toEqual([]);
      });
    }
  });
});
