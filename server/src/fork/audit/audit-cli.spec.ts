import { Test } from '@nestjs/testing';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetForkEnv } from 'src/fork/config/fork-env.js';
import { ForkCliModule } from 'src/fork/fork-cli.module.js';
import { CliService } from 'src/services/cli.service.js';

const setup = async (resetAdminPassword: CliService['resetAdminPassword']) => {
  const cli = { resetAdminPassword } as CliService;
  const moduleRef = await Test.createTestingModule({
    imports: [ForkCliModule],
    providers: [{ provide: CliService, useValue: cli }],
  }).compile();
  await moduleRef.init();
  return { cli, close: () => moduleRef.close() };
};

describe('reset-admin-password audit', () => {
  let dir: string;
  let file: string;

  const readEvents = () =>
    readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, any>);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'audit-cli-'));
    file = join(dir, 'audit.log');
    process.env.ALLAMIRO_AUDIT_ENABLED = 'true';
    process.env.ALLAMIRO_AUDIT_STDOUT = 'false';
    process.env.ALLAMIRO_AUDIT_FILE = file;
    resetForkEnv();
  });

  afterEach(() => {
    delete process.env.ALLAMIRO_AUDIT_ENABLED;
    delete process.env.ALLAMIRO_AUDIT_STDOUT;
    delete process.env.ALLAMIRO_AUDIT_FILE;
    resetForkEnv();
    rmSync(dir, { recursive: true, force: true });
  });

  it('records a successful reset without the password and flushes on shutdown', async () => {
    const admin = { id: 'admin-1' };
    const { cli, close } = await setup(async (ask) => {
      const { newPassword } = await ask(admin as never);
      return { admin, password: newPassword || 'generated-password', provided: !!newPassword } as never;
    });

    const result = await cli.resetAdminPassword(() =>
      Promise.resolve({ newPassword: undefined, invalidateSessions: true }),
    );
    await close();

    expect(result).toMatchObject({ password: 'generated-password' });
    const events = readEvents();
    expect(events.at(-1)).toMatchObject({
      action: 'user.password_reset',
      outcome: 'success',
      targets: [{ type: 'user', id: 'admin-1' }],
      details: { source: 'cli', command: 'reset-admin-password', randomlyGenerated: true, invalidateSessions: true },
    });
    expect(readFileSync(file, 'utf8')).not.toContain('generated-password');
  });

  it('records a failed reset and rethrows', async () => {
    const { cli, close } = await setup(() => Promise.reject(new Error('Admin account does not exist')));

    await expect(cli.resetAdminPassword(vi.fn())).rejects.toThrow('Admin account does not exist');
    await close();

    expect(readEvents().at(-1)).toMatchObject({
      action: 'user.password_reset',
      outcome: 'failure',
      reason: 'Admin account does not exist',
    });
  });
});
