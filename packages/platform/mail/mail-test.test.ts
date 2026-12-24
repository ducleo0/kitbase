import { describe, expect, it } from 'vitest';
import { MailDeliveryError } from './errors.js';
import type { MailMessage } from './index.js';
import { formatMailTestResult, runMailTest } from './mail-test.js';

describe('runMailTest', () => {
  it('sends one plain message with no link and reports sent', async () => {
    const sent: MailMessage[] = [];
    const outcome = await runMailTest(
      {
        send: (message) => {
          sent.push(message);
          return Promise.resolve();
        },
      },
      'owner@tiemlan.vn',
      new Date('2026-12-23T10:00:00Z'),
    );
    expect(outcome).toEqual({ result: 'sent' });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('owner@tiemlan.vn');
    expect(sent[0]?.text).not.toMatch(/https?:/);
    expect(formatMailTestResult(outcome)).toBe('mail-test: sent');
  });

  it('turns a delivery failure into its code and reply code', async () => {
    const outcome = await runMailTest(
      { send: () => Promise.reject(new MailDeliveryError('auth_failed', 535)) },
      'owner@tiemlan.vn',
    );
    expect(outcome).toEqual({ result: 'auth_failed', responseCode: 535 });
    expect(formatMailTestResult(outcome)).toBe(
      'mail-test: auth_failed (SMTP 535)',
    );
    expect(formatMailTestResult({ result: 'unreachable' })).toBe(
      'mail-test: unreachable',
    );
  });

  it('does not hide programming errors as SMTP failures', async () => {
    await expect(
      runMailTest(
        { send: () => Promise.reject(new TypeError('bug')) },
        'owner@tiemlan.vn',
      ),
    ).rejects.toThrow(TypeError);
  });
});
