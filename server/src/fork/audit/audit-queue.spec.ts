import { AuditRecord, AuditTransport, NonRetryableError, QueuedSink } from 'src/fork/audit/audit-queue.js';

const record = (index: number) => ({ line: `line-${index}`, event: {} }) as unknown as AuditRecord;

class MemoryTransport implements AuditTransport {
  readonly name = 'memory';
  written: string[] = [];
  failures: Error[] = [];
  gate?: Promise<void>;

  async write(records: AuditRecord[]) {
    await this.gate;
    const failure = this.failures.shift();
    if (failure) {
      throw failure;
    }
    this.written.push(...records.map(({ line }) => line));
  }
}

const setup = (options: Partial<{ capacity: number; batchSize: number; maxRetries: number }> = {}) => {
  const transport = new MemoryTransport();
  const onError = vi.fn();
  const sink = new QueuedSink(transport, {
    capacity: 3,
    batchSize: 2,
    maxRetries: 2,
    backoffMs: () => 1,
    onError,
    ...options,
  });
  return { transport, sink, onError };
};

describe(QueuedSink.name, () => {
  it('delivers records in order and in batches', async () => {
    const { transport, sink } = setup();
    const write = vi.spyOn(transport, 'write');
    for (const index of [1, 2, 3]) {
      sink.enqueue(record(index));
    }

    await expect(sink.flush(1000)).resolves.toBe(true);
    expect(transport.written).toEqual(['line-1', 'line-2', 'line-3']);
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('never blocks the caller', () => {
    const { transport, sink } = setup();
    transport.gate = new Promise(() => {});

    const started = performance.now();
    sink.enqueue(record(1));
    expect(performance.now() - started).toBeLessThan(50);
    expect(transport.written).toEqual([]);
  });

  it('drops records when the queue is full and counts them', async () => {
    const { transport, sink } = setup({ capacity: 3 });
    const { promise, resolve: release } = Promise.withResolvers<void>();
    transport.gate = promise;

    const accepted = [1, 2, 3, 4, 5].map((index) => sink.enqueue(record(index)));

    expect(accepted).toEqual([true, true, true, false, false]);
    expect(sink.dropped).toBe(2);
    expect(sink.size).toBe(3);

    release();
    await sink.flush(1000);
    expect(transport.written).toEqual(['line-1', 'line-2', 'line-3']);
  });

  it('retries a failed batch with backoff', async () => {
    const { transport, sink, onError } = setup();
    transport.failures = [new Error('down'), new Error('still down')];
    sink.enqueue(record(1));

    await sink.flush(1000);
    expect(transport.written).toEqual(['line-1']);
    expect(onError).toHaveBeenCalledTimes(2);
    expect(sink.failed).toBe(0);
  });

  it('gives up after the retry limit and counts the lost records', async () => {
    const { transport, sink, onError } = setup({ maxRetries: 1 });
    transport.failures = [new Error('down'), new Error('down'), new Error('down')];
    sink.enqueue(record(1));
    sink.enqueue(record(2));
    sink.enqueue(record(3));

    await sink.flush(1000);
    expect(sink.failed).toBe(2);
    expect(transport.written).toEqual(['line-3']);
    expect(onError).toHaveBeenCalledTimes(3);
  });

  it('does not retry a non-retryable error', async () => {
    const { transport, sink } = setup({ maxRetries: 5 });
    transport.failures = [new NonRetryableError('rejected')];
    sink.enqueue(record(1));

    await sink.flush(1000);
    expect(sink.failed).toBe(1);
    expect(transport.written).toEqual([]);
  });

  it('stops accepting records after close and flushes the rest', async () => {
    const { transport, sink } = setup();
    sink.enqueue(record(1));
    await sink.close(1000);

    expect(transport.written).toEqual(['line-1']);
    expect(sink.enqueue(record(2))).toBe(false);
    expect(sink.dropped).toBe(1);
  });

  it('gives up flushing after the timeout on close', async () => {
    const { transport, sink } = setup();
    transport.gate = new Promise(() => {});
    sink.enqueue(record(1));

    await sink.close(20);
    expect(sink.failed).toBe(1);
  });
});
