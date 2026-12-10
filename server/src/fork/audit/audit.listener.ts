import { Injectable } from '@nestjs/common';
import { Request } from 'express';
import { CLS_REQ, ClsServiceManager } from 'nestjs-cls';
import { OnEvent } from 'src/decorators.js';
import { changedKeyPaths } from 'src/fork/audit/audit-config-diff.js';
import { getAuditRequestState } from 'src/fork/audit/audit-request-state.js';
import { ForkAuditService } from 'src/fork/audit/audit.service.js';
import type { ArgOf } from 'src/repositories/event.repository.js';

@Injectable()
export class ForkAuditListener {
  constructor(private audit: ForkAuditService) {}

  @OnEvent({ name: 'ConfigUpdate' })
  onConfigUpdate({ oldConfig, newConfig }: ArgOf<'ConfigUpdate'>) {
    if (!this.audit.enabled) {
      return;
    }

    try {
      const changedKeys = changedKeyPaths(oldConfig, newConfig);
      const cls = ClsServiceManager.getClsService();
      const req = cls.isActive() ? cls.get<Request | undefined>(CLS_REQ) : undefined;
      if (req) {
        getAuditRequestState(req).details.changedKeys = changedKeys;
        return;
      }

      this.audit.record({
        action: 'system_config.update',
        outcome: 'success',
        targets: [{ type: 'system_config', id: 'system-config' }],
        details: { changedKeys },
      });
    } catch (error) {
      this.audit.reportError('config diff', error);
    }
  }
}
