// K01-P3 (ADR-026 §6.2): the quote runs 300 ms after the last change, with at
// most one request in flight; starting a newer one aborts the older one, and
// only the newest result is delivered.
export const quoteDelay = 300;

export interface QuoteTimers {
  set(callback: () => void, delay: number): unknown;
  clear(handle: unknown): void;
}
const browserTimers: QuoteTimers = {
  set: (callback, delay) => setTimeout(callback, delay),
  clear: (handle) => {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

export class QuoteScheduler<Request, Result> {
  private timer: unknown;
  private pending: Request | undefined;
  private running: AbortController | undefined;
  private disposed = false;
  // A method, so checks after an await read the current value.
  private stopped() {
    return this.disposed;
  }

  constructor(
    private readonly options: {
      run: (request: Request, signal: AbortSignal) => Promise<Result>;
      onResult: (result: Result, request: Request) => void;
      onError: (request: Request) => void;
      onBusy?: (busy: boolean) => void;
      delay?: number;
      timers?: QuoteTimers;
    },
  ) {}

  private get timers() {
    return this.options.timers ?? browserTimers;
  }

  /** Restarts the wait; the latest request wins. */
  schedule(request: Request) {
    if (this.disposed) return;
    this.pending = request;
    if (this.timer !== undefined) this.timers.clear(this.timer);
    this.timer = this.timers.set(() => {
      this.timer = undefined;
      void this.fire();
    }, this.options.delay ?? quoteDelay);
  }

  private async fire() {
    const request = this.pending;
    this.pending = undefined;
    if (request === undefined || this.disposed) return;
    this.running?.abort();
    const controller = new AbortController();
    this.running = controller;
    this.options.onBusy?.(true);
    try {
      const result = await this.options.run(request, controller.signal);
      if (controller.signal.aborted || this.stopped()) return;
      this.options.onResult(result, request);
    } catch {
      if (controller.signal.aborted || this.stopped()) return;
      this.options.onError(request);
    } finally {
      if (this.running === controller) {
        this.running = undefined;
        if (!this.stopped()) this.options.onBusy?.(false);
      }
    }
  }

  dispose() {
    this.disposed = true;
    if (this.timer !== undefined) this.timers.clear(this.timer);
    this.running?.abort();
  }
}
