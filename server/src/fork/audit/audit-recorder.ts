import { hostname } from 'node:os';
import { AuditContext, buildAuditEvent, emptyContext } from 'src/fork/audit/audit-event.js';
import { AuditStream } from 'src/fork/audit/audit-stream.js';
import { AuditEventInput } from 'src/fork/audit/audit.types.js';
import { AuditConfig } from 'src/fork/config/audit.env.js';

export type AuditLogger = { warn(message: string): void; error(message: string): void };

export class RateLimitedLog {
  private last = new Map<string, { at: number; suppressed: number }>();

  constructor(
    private intervalMs: number,
    private now: () => number = () => Date.now(),
  ) {}

  check(key: string): { log: boolean; suppressed: number } {
    const now = this.now();
    const entry = this.last.get(key);
    if (entry && now - entry.at < this.intervalMs) {
      entry.suppressed++;
      return { log: false, suppressed: entry.suppressed };
    }
    const suppressed = entry?.suppressed ?? 0;
    this.last.set(key, { at: now, suppressed: 0 });
    return { log: true, suppressed };
  }
}

export class ApiKeyUsageTracker {
  private seen = new Map<string, number>();

  constructor(
    private windowMs: number,
    private maxEntries = 10_000,
  ) {}

  shouldRecord(apiKeyId: string, now: number): boolean {
    if (this.windowMs <= 0) {
      return true;
    }

    const last = this.seen.get(apiKeyId);
    if (last !== undefined && now - last < this.windowMs) {
      return false;
    }

    this.seen.delete(apiKeyId);
    this.seen.set(apiKeyId, now);
    if (this.seen.size > this.maxEntries) {
      const oldest = this.seen.keys().next().value;
      if (oldest !== undefined) {
        this.seen.delete(oldest);
      }
    }
    return true;
  }
}

export const DROPPED_EVENTS_METRIC = 'allamiro_audit_dropped_events';

export class AuditRecorder {
  private errors: RateLimitedLog;
  private reportedLost: Record<string, number> = {};
  readonly apiKeyUsage: ApiKeyUsageTracker;

  constructor(
    private config: AuditConfig,
    readonly stream: AuditStream,
    private logger: AuditLogger,
    private options: {
      host?: string;
      now?: () => Date;
      errorLogIntervalMs?: number;
      onLost?: (count: number) => void;
    } = {},
  ) {
    this.errors = new RateLimitedLog(options.errorLogIntervalMs ?? 60_000, () => this.now().getTime());
    this.apiKeyUsage = new ApiKeyUsageTracker(config.apiKeySuccessWindowMs);
  }

  private now() {
    return this.options.now?.() ?? new Date();
  }

  record(input: AuditEventInput, context: AuditContext = emptyContext()): void {
    try {
      const event = buildAuditEvent(input, context, {
        host: this.options.host ?? hostname(),
        maxTargets: this.config.maxTargets,
        now: this.now(),
      });
      this.stream.publish(event);
    } catch (error) {
      this.reportError('record', error);
    }
  }

  reportError(source: string, error: unknown) {
    try {
      const { log, suppressed } = this.errors.check(source);
      if (log) {
        const extra = suppressed > 0 ? ` (${suppressed} similar errors suppressed)` : '';
        this.logger.error(`Audit ${source} failed: ${error instanceof Error ? error.message : String(error)}${extra}`);
      }
    } catch {
      return;
    }
  }

  checkLost(): number {
    const counts = this.stream.lostCounts();
    const delta: Record<string, number> = {};
    let total = 0;
    for (const [sink, count] of Object.entries(counts)) {
      const change = count - (this.reportedLost[sink] ?? 0);
      if (!(change > 0)) {
        continue;
      }

      delta[sink] = change;
      total += change;
    }
    this.reportedLost = counts;

    if (total > 0) {
      const summary = Object.entries(delta)
        .map(([sink, count]) => `${sink}: ${count}`)
        .join(', ');
      this.logger.warn(`Audit events were dropped because a sink queue was full or failed (${summary})`);
      this.options.onLost?.(total);
      this.record({
        action: 'audit.events_dropped',
        outcome: 'failure',
        reason: 'queue_overflow_or_sink_failure',
        details: { dropped: delta },
      });
    }
    return total;
  }
}
