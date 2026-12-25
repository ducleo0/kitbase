// K01-P3 (ADR-026 §6.2): 300 ms after the last change, at most one request in
// flight, the older one aborted and its result never shown.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuoteScheduler, quoteDelay } from './quote-scheduler.js';

describe('QuoteScheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function setup() {
    const calls: {
      request: string;
      signal: AbortSignal;
      resolve: (value: string) => void;
      reject: () => void;
    }[] = [];
    const results: string[] = [];
    const errors: string[] = [];
    const busy: boolean[] = [];
    const scheduler = new QuoteScheduler<string, string>({
      run: (request, signal) =>
        new Promise<string>((resolve, reject) => {
          calls.push({
            request,
            signal,
            resolve,
            reject: () => {
              reject(new Error('x'));
            },
          });
        }),
      onResult: (result) => results.push(result),
      onError: (request) => errors.push(request),
      onBusy: (value) => busy.push(value),
    });
    return { scheduler, calls, results, errors, busy };
  }

  it('waits 300 ms after the last change and sends only the latest input', async () => {
    const { scheduler, calls } = setup();
    expect(quoteDelay).toBe(300);
    scheduler.schedule('a');
    await vi.advanceTimersByTimeAsync(299);
    scheduler.schedule('ab');
    await vi.advanceTimersByTimeAsync(299);
    expect(calls).toHaveLength(0);
    scheduler.schedule('abc');
    await vi.advanceTimersByTimeAsync(300);
    expect(calls.map((call) => call.request)).toEqual(['abc']);
  });

  it('aborts the running request when a newer one starts and drops its result', async () => {
    const { scheduler, calls, results, busy } = setup();
    scheduler.schedule('first');
    await vi.advanceTimersByTimeAsync(300);
    scheduler.schedule('second');
    await vi.advanceTimersByTimeAsync(300);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.signal.aborted).toBe(true);
    expect(calls[1]?.signal.aborted).toBe(false);
    calls[0]?.resolve('old');
    calls[1]?.resolve('new');
    await vi.runAllTimersAsync();
    expect(results).toEqual(['new']);
    expect(busy).toEqual([true, true, false]);
  });

  it('reports a failure of the latest request only', async () => {
    const { scheduler, calls, errors, results } = setup();
    scheduler.schedule('a');
    await vi.advanceTimersByTimeAsync(300);
    calls[0]?.reject();
    await vi.runAllTimersAsync();
    expect(errors).toEqual(['a']);
    expect(results).toEqual([]);
  });

  it('stops after dispose: no timer fires, the running request is aborted', async () => {
    const { scheduler, calls, results } = setup();
    scheduler.schedule('a');
    await vi.advanceTimersByTimeAsync(300);
    scheduler.schedule('b');
    scheduler.dispose();
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.signal.aborted).toBe(true);
    calls[0]?.resolve('late');
    await vi.runAllTimersAsync();
    expect(results).toEqual([]);
  });
});
