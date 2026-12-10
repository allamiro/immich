import { Global, Module } from '@nestjs/common';
import { ForkAuditService } from 'src/fork/audit/audit.service.js';

@Global()
@Module({
  providers: [ForkAuditService],
  exports: [ForkAuditService],
})
export class ForkAuditModule {}
