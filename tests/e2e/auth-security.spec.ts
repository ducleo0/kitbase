import { expect, test } from '@playwright/test';
import {
  getSession,
  jsonHeaders,
  loginByUI,
  newEmail,
  origin,
} from './auth-helpers.js';

test.describe('C01-S01 API boundary', () => {
  test('all mutation endpoints reject foreign or missing Origin and non-JSON content', async ({
    request,
  }) => {
    const bodies = {
      '/api/auth/login/start': { email: newEmail() },
      '/api/auth/sign-in/email-otp': { email: newEmail(), otp: '123456' },
      '/api/auth/sign-out': {},
      '/api/auth/revoke-sessions': {},
    };
    for (const [endpoint, data] of Object.entries(bodies)) {
      for (const headers of [
        { 'Content-Type': 'application/json' },
        {
          Origin: 'https://outside.example',
          'Content-Type': 'application/json',
        },
        { Origin: origin, 'Content-Type': 'text/plain' },
        { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
      ]) {
        const response = await request.post(endpoint, {
          headers,
          data: JSON.stringify(data),
        });
        expect(
          [400, 403, 415],
          `${endpoint} must reject an unsafe request`,
        ).toContain(response.status());
      }
    }
  });

  test('bad email payloads are validation failures, not server errors', async ({
    request,
  }) => {
    for (const email of [
      '',
      'not-an-email',
      '😀',
      'a'.repeat(10_000),
      'lan@example.com\r\nBcc: victim@example.com',
    ]) {
      const response = await request.post('/api/auth/login/start', {
        headers: jsonHeaders,
        data: { email },
      });
      expect(response.status()).toBe(400);
    }
  });

  test('session cookies are private and a stolen cookie is invalid immediately after logout', async ({
    page,
    browser,
  }) => {
    await loginByUI(page, newEmail());
    const cookies = await page.context().cookies();
    const sessionCookies = cookies.filter((cookie) =>
      cookie.name.includes('session'),
    );
    expect(sessionCookies.length).toBeGreaterThan(0);
    for (const cookie of sessionCookies) {
      expect(cookie.httpOnly).toBe(true);
      expect(cookie.sameSite).toBe('Lax');
      expect(cookie.domain.startsWith('.')).toBe(false);
      expect(cookie.domain).toBe('127.0.0.1');
    }
    const storage = await page.evaluate(() => ({
      local: Object.keys(localStorage),
      session: Object.keys(sessionStorage),
    }));
    expect(storage.local.join(' ')).not.toMatch(/token|session|auth/i);
    expect(storage.session.join(' ')).not.toMatch(/token|session|auth/i);
    const captured = await browser.newContext({ baseURL: origin });
    try {
      await captured.addCookies(cookies);
      expect(await getSession(captured.request)).not.toBeNull();
      const response = await page.request.post('/api/auth/sign-out', {
        headers: jsonHeaders,
        data: {},
      });
      expect(response.ok()).toBe(true);
      expect(await getSession(captured.request)).toBeNull();
    } finally {
      await captured.close();
    }
  });
});
