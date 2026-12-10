import { AuditChain, verifyAuditLines } from 'src/fork/audit/audit-chain.js';
import { emptyContext } from 'src/fork/audit/audit-event.js';
import { AuditRecord, AuditTransport } from 'src/fork/audit/audit-queue.js';
import { ApiKeyUsageTracker, AuditRecorder, RateLimitedLog } from 'src/fork/audit/audit-recorder.js';
import { AuditStream } from 'src/fork/audit/audit-stream.js';
import { parseForkEnv } from 'src/fork/config/fork-env.js';

class MemoryTransport implements AuditTransport {
  lines: string[] = [];
  gate?: Promise<void>;
  constructor(readonly name: string) {}

  async write(records: AuditRecord[]) {
    await this.gate;
    this.lines.push(...records.map(({ line }) => line));
  }
}

const setup = (env: Record<string, string> = {}) => {
  const config = parseForkEnv({ ALLAMIRO_AUDIT_ENABLED: 'true', ...env }).audit;
  const memory = new MemoryTransport('memory');
  const stream = new AuditStream(
    [{ transport: memory, batchSize: 10, maxRetries: 0 }],
    {
      capacity: config.queueSize,
      onError: () => {},
    },
    new AuditChain('chain-1'),
  );
  const logger = { warn: vi.fn(), error: vi.fn() };
  const onLost = vi.fn();
  const recorder = new AuditRecorder(config, stream, logger, { host: 'host-1', onLost });
  return { recorder, stream, memory, logger, onLost };
};

describe(AuditRecorder.name, () => {
  it('writes chained JSON lines that verify', async () => {
    const { recorder, stream, memory } = setup();
    recorder.record({ action: 'auth.login', outcome: 'success' }, { ...emptyContext(), sourceIp: '203.0.113.7' });
    recorder.record({ action: 'auth.logout', outcome: 'success' });
    await stream.close(1000);

    expect(memory.lines).toHaveLength(2);
    expect(JSON.parse(memory.lines[0])).toMatchObject({
      action: 'auth.login',
      sourceIp: '203.0.113.7',
      host: 'host-1',
      seq: 1,
    });
    expect(verifyAuditLines(memory.lines).ok).toBe(true);
  });

  it('never throws, even when building the event fails', () => {
    const { recorder, logger } = setup();
    const input = {
      action: 'auth.login',
      outcome: 'success',
      get details(): never {
        throw new Error('boom');
      },
    } as never;

    expect(() => recorder.record(input)).not.toThrow();
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('boom'));
  });

  it('rate limits error logs', () => {
    const { recorder, logger } = setup();
    for (let index = 0; index < 5; index++) {
      recorder.reportError('sink file', new Error('disk full'));
    }
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it('reports dropped events with a warning, a metric and an audit event', async () => {
    const { recorder, stream, memory, logger, onLost } = setup({ ALLAMIRO_AUDIT_QUEUE_SIZE: '2' });
    const { promise, resolve: release } = Promise.withResolvers<void>();
    memory.gate = promise;

    for (let index = 0; index < 5; index++) {
      recorder.record({ action: 'download.original', outcome: 'success' });
    }
    release();
    await stream.sinks[0].flush(1000);

    expect(recorder.checkLost()).toBe(3);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('memory: 3'));
    expect(onLost).toHaveBeenCalledWith(3);

    await stream.close(1000);
    expect(memory.lines).toHaveLength(3);
    expect(JSON.parse(memory.lines.at(-1)!)).toMatchObject({
      action: 'audit.events_dropped',
      details: { dropped: { memory: 3 } },
    });
    expect(verifyAuditLines(memory.lines).chains[0].firstBreak).toMatchObject({
      problem: expect.stringContaining('missing'),
    });

    expect(recorder.checkLost()).toBe(0);
    expect(onLost).toHaveBeenCalledTimes(1);
  });
});

describe(RateLimitedLog.name, () => {
  it('allows one message per interval and counts the suppressed ones', () => {
    let now = 0;
    const log = new RateLimitedLog(1000, () => now);
    expect(log.check('a')).toEqual({ log: true, suppressed: 0 });
    expect(log.check('a').log).toBe(false);
    expect(log.check('b').log).toBe(true);
    now = 1500;
    expect(log.check('a')).toEqual({ log: true, suppressed: 1 });
  });
});

describe(ApiKeyUsageTracker.name, () => {
  it('records the first use per key per window', () => {
    const tracker = new ApiKeyUsageTracker(1000);
    expect(tracker.shouldRecord('key-1', 0)).toBe(true);
    expect(tracker.shouldRecord('key-1', 500)).toBe(false);
    expect(tracker.shouldRecord('key-2', 500)).toBe(true);
    expect(tracker.shouldRecord('key-1', 1000)).toBe(true);
  });

  it('records every use when the window is 0', () => {
    const tracker = new ApiKeyUsageTracker(0);
    expect(tracker.shouldRecord('key-1', 0)).toBe(true);
    expect(tracker.shouldRecord('key-1', 0)).toBe(true);
  });

  it('keeps a bounded number of keys', () => {
    const tracker = new ApiKeyUsageTracker(1000, 2);
    tracker.shouldRecord('a', 0);
    tracker.shouldRecord('b', 0);
    tracker.shouldRecord('c', 0);
    expect(tracker.shouldRecord('a', 1)).toBe(true);
    expect(tracker.shouldRecord('c', 1)).toBe(false);
  });
});
