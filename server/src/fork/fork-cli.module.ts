import { Module } from '@nestjs/common';
import { ForkAuditCliHook } from 'src/fork/audit/audit-cli.js';
import { ForkModule } from 'src/fork/fork.module.js';

@Module({
  imports: [ForkModule],
  providers: [ForkAuditCliHook],
})
export class ForkCliModule {}
