import { Injectable } from '@nestjs/common';
import { AuditEventInput } from 'src/fork/audit/audit.types.js';
import { getForkEnv } from 'src/fork/config/fork-env.js';

@Injectable()
export class ForkAuditService {
  private readonly enabled = getForkEnv().audit.enabled;

  record(input: AuditEventInput): void {
    if (!this.enabled) {
      return;
    }

    try {
      process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), ...input })}\n`);
    } catch {
      return;
    }
  }
}
