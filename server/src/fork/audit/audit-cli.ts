import { Injectable, OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ForkAuditService } from 'src/fork/audit/audit.service.js';
import { CliService } from 'src/services/cli.service.js';

type ResetAdminPassword = CliService['resetAdminPassword'];

@Injectable()
export class ForkAuditCliHook implements OnModuleInit {
  constructor(
    private moduleRef: ModuleRef,
    private audit: ForkAuditService,
  ) {}

  onModuleInit() {
    if (!this.audit.enabled) {
      return;
    }

    const cli = this.moduleRef.get(CliService, { strict: false });
    const original: ResetAdminPassword = cli.resetAdminPassword.bind(cli);
    cli.resetAdminPassword = (ask) => this.auditResetAdminPassword(original, ask);
  }

  private async auditResetAdminPassword(original: ResetAdminPassword, ask: Parameters<ResetAdminPassword>[0]) {
    let invalidateSessions: boolean | null = null;
    const details = { source: 'cli', command: 'reset-admin-password' };
    try {
      const result = await original(async (admin) => {
        const answer = await ask(admin);
        invalidateSessions = answer.invalidateSessions;
        return answer;
      });
      this.audit.record({
        action: 'user.password_reset',
        outcome: 'success',
        targets: [{ type: 'user', id: result.admin.id }],
        details: { ...details, randomlyGenerated: !result.provided, invalidateSessions },
      });
      return result;
    } catch (error) {
      this.audit.record({
        action: 'user.password_reset',
        outcome: 'failure',
        reason: error instanceof Error ? error.message : 'unknown_error',
        details,
      });
      throw error;
    }
  }
}
