import { Writable } from 'node:stream';
import { AuditRecord, AuditTransport } from 'src/fork/audit/audit-queue.js';

export class StreamTransport implements AuditTransport {
  constructor(
    readonly name: string,
    private stream: Writable,
  ) {}

  write(records: AuditRecord[]): Promise<void> {
    const text = records.map(({ line }) => `${line}\n`).join('');
    return new Promise((resolve, reject) => {
      this.stream.write(text, (error) => (error ? reject(error) : resolve()));
    });
  }
}
