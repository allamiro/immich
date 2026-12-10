import { Module, OnModuleInit } from '@nestjs/common';
import { ForkAuditModule } from 'src/fork/audit/audit.module.js';
import { getForkEnv } from 'src/fork/config/fork-env.js';
import { ForkLoginProtectionModule } from 'src/fork/login-protection/login-protection.module.js';
import { ForkSecurityHeadersModule } from 'src/fork/security-headers/security-headers.module.js';
import { ForkSessionPolicyModule } from 'src/fork/session-policy/session-policy.module.js';

@Module({
  imports: [ForkAuditModule, ForkLoginProtectionModule, ForkSecurityHeadersModule, ForkSessionPolicyModule],
})
export class ForkModule implements OnModuleInit {
  onModuleInit() {
    getForkEnv();
  }
}
