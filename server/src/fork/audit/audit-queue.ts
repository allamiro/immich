import { setTimeout as sleep } from 'node:timers/promises';
import { ChainFields } from 'src/fork/audit/audit-chain.js';
import { AuditEventBody } from 'src/fork/audit/audit-event.js';

export type SealedAuditEvent = AuditEventBody & ChainFields;

export type AuditRecord = { event: SealedAuditEvent; line: string };

export interface AuditTransport {
  readonly name: string;
  write(records: AuditRecord[]): Promise<void>;
  close?(): Promise<void>;
}

export class NonRetryableError extends Error {}

export type QueuedSinkOptions = {
  capacity: number;
  batchSize: number;
  maxRetries: number;
  backoffMs?: (attempt: number) => number;
  onError: (sink: string, error: unknown) => void;
};

const defaultBackoff = (attempt: number) => Math.min(1000 * 2 ** (attempt - 1), 30_000);

export class QueuedSink {
  private buffer: AuditRecord[] = [];
  private draining = false;
  private closed = false;
  private idleWaiters: (() => void)[] = [];
  private wake?: () => void;
  dropped = 0;
  failed = 0;

  constructor(
    readonly transport: AuditTransport,
    private options: QueuedSinkOptions,
  ) {}

  get name() {
    return this.transport.name;
  }

  get size() {
    return this.buffer.length;
  }

  enqueue(record: AuditRecord): boolean {
    if (this.closed || this.buffer.length >= this.options.capacity) {
      this.dropped++;
      return false;
    }

    this.buffer.push(record);
    if (!this.draining) {
      this.draining = true;
      setImmediate(() => void this.drain());
    }
    return true;
  }

  private async drain() {
    let attempt = 0;
    try {
      while (this.buffer.length > 0) {
        const batch = this.buffer.slice(0, this.options.batchSize);
        try {
          await this.transport.write(batch);
          this.buffer.splice(0, batch.length);
          attempt = 0;
        } catch (error) {
          this.options.onError(this.name, error);
          attempt++;
          if (error instanceof NonRetryableError || attempt > this.options.maxRetries || this.closed) {
            this.buffer.splice(0, batch.length);
            this.failed += batch.length;
            attempt = 0;
            continue;
          }
          await this.pause((this.options.backoffMs ?? defaultBackoff)(attempt));
        }
      }
    } finally {
      this.draining = false;
      for (const resolve of this.idleWaiters.splice(0)) {
        resolve();
      }
    }
  }

  private async pause(ms: number) {
    const controller = new AbortController();
    this.wake = () => controller.abort();
    try {
      await sleep(ms, undefined, { signal: controller.signal, ref: false });
    } catch {
      return;
    } finally {
      this.wake = undefined;
    }
  }

  async flush(timeoutMs: number): Promise<boolean> {
    if (!this.draining && this.buffer.length === 0) {
      return true;
    }

    const idle = new Promise<boolean>((resolve) => {
      this.idleWaiters.push(() => resolve(true));
    });
    const timeout = sleep(timeoutMs, false, { ref: false });
    return Promise.race([idle, timeout]);
  }

  async close(timeoutMs: number) {
    this.closed = true;
    this.wake?.();
    const flushed = await this.flush(timeoutMs);
    if (!flushed) {
      this.failed += this.buffer.length;
      this.buffer = [];
    }
    await this.transport.close?.();
  }
}
