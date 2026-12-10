import { AuditChain } from 'src/fork/audit/audit-chain.js';
import { AuditEventBody } from 'src/fork/audit/audit-event.js';
import { AuditTransport, QueuedSink, QueuedSinkOptions } from 'src/fork/audit/audit-queue.js';
import { FileTransport } from 'src/fork/audit/sinks/file.transport.js';
import { StreamTransport } from 'src/fork/audit/sinks/stream.transport.js';
import { SyslogTransport } from 'src/fork/audit/sinks/syslog.transport.js';
import { WebhookTransport } from 'src/fork/audit/sinks/webhook.transport.js';
import { AuditConfig } from 'src/fork/config/audit.env.js';

export type SinkSpec = { transport: AuditTransport; batchSize: number; maxRetries: number };

export const createSinkSpecs = (config: AuditConfig): SinkSpec[] => {
  const specs: SinkSpec[] = [];
  if (config.stdout) {
    specs.push({ transport: new StreamTransport('stdout', process.stdout), batchSize: 200, maxRetries: 0 });
  }
  if (config.file) {
    specs.push({ transport: new FileTransport(config.file), batchSize: 500, maxRetries: Infinity });
  }
  if (config.syslog) {
    specs.push({ transport: new SyslogTransport(config.syslog), batchSize: 100, maxRetries: Infinity });
  }
  if (config.webhook) {
    specs.push({
      transport: new WebhookTransport(config.webhook),
      batchSize: config.webhook.batchSize,
      maxRetries: config.webhook.maxRetries,
    });
  }
  return specs;
};

export class AuditStream {
  readonly sinks: QueuedSink[];

  constructor(
    specs: SinkSpec[],
    options: Pick<QueuedSinkOptions, 'capacity' | 'onError' | 'backoffMs'>,
    readonly chain = new AuditChain(),
  ) {
    this.sinks = specs.map(
      ({ transport, batchSize, maxRetries }) => new QueuedSink(transport, { ...options, batchSize, maxRetries }),
    );
  }

  publish(body: AuditEventBody) {
    const event = this.chain.seal(body);
    const line = JSON.stringify(event);
    for (const sink of this.sinks) {
      sink.enqueue({ event, line });
    }
    return event;
  }

  lostCounts(): Record<string, number> {
    return Object.fromEntries(this.sinks.map((sink) => [sink.name, sink.dropped + sink.failed]));
  }

  async close(timeoutMs: number) {
    await Promise.all(this.sinks.map((sink) => sink.close(timeoutMs)));
  }
}
