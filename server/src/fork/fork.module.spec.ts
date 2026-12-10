import { Test } from '@nestjs/testing';
import { ForkAuditService } from 'src/fork/audit/audit.service.js';
import { resetForkEnv } from 'src/fork/config/fork-env.js';
import { ForkModule } from 'src/fork/fork.module.js';

describe(ForkModule.name, () => {
  afterEach(() => {
    delete process.env.ALLAMIRO_AUDIT_ENABLED;
    resetForkEnv();
  });

  it('boots and provides the audit service', async () => {
    resetForkEnv();
    const moduleRef = await Test.createTestingModule({ imports: [ForkModule] }).compile();
    await moduleRef.init();

    const audit = moduleRef.get(ForkAuditService);
    expect(() => audit.record({ action: 'auth.login', outcome: 'success' })).not.toThrow();

    await moduleRef.close();
  });

  it('refuses to boot with an invalid variable', async () => {
    resetForkEnv();
    process.env.ALLAMIRO_AUDIT_ENABLED = 'sometimes';

    await expect(Test.createTestingModule({ imports: [ForkModule] }).compile()).rejects.toThrow(
      /ALLAMIRO_AUDIT_ENABLED/,
    );
  });
});
