import { FileHandle, mkdir, open } from 'node:fs/promises';
import { dirname } from 'node:path';
import { AuditRecord, AuditTransport } from 'src/fork/audit/audit-queue.js';

export class FileTransport implements AuditTransport {
  readonly name = 'file';
  private handle?: FileHandle;

  constructor(private path: string) {}

  private async getHandle() {
    if (!this.handle) {
      await mkdir(dirname(this.path), { recursive: true, mode: 0o750 });
      this.handle = await open(this.path, 'a', 0o600);
    }
    return this.handle;
  }

  async write(records: AuditRecord[]): Promise<void> {
    const text = records.map(({ line }) => `${line}\n`).join('');
    try {
      const handle = await this.getHandle();
      await handle.appendFile(text, 'utf8');
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  async close() {
    const handle = this.handle;
    this.handle = undefined;
    await handle?.close().catch(() => {});
  }
}
