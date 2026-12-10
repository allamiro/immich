import { CLS_ID, CLS_REQ, ClsServiceManager } from 'nestjs-cls';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ForkAuditService } from 'src/fork/audit/audit.service.js';
import { resetForkEnv } from 'src/fork/config/fork-env.js';

const moduleRef = { get: vi.fn() } as never;

describe(ForkAuditService.name, () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'audit-service-'));
    file = join(dir, 'audit.log');
  });

  afterEach(() => {
    for (const name of ['ALLAMIRO_AUDIT_ENABLED', 'ALLAMIRO_AUDIT_STDOUT', 'ALLAMIRO_AUDIT_FILE']) {
      delete process.env[name];
    }
    resetForkEnv();
    rmSync(dir, { recursive: true, force: true });
  });

  const enable = () => {
    process.env.ALLAMIRO_AUDIT_ENABLED = 'true';
    process.env.ALLAMIRO_AUDIT_STDOUT = 'false';
    process.env.ALLAMIRO_AUDIT_FILE = file;
    resetForkEnv();
  };

  it('does nothing when the audit trail is off', async () => {
    resetForkEnv();
    const sut = new ForkAuditService(moduleRef);
    sut.onModuleInit();
    sut.record({ action: 'auth.login', outcome: 'success' });
    await sut.onApplicationShutdown();

    expect(sut.enabled).toBe(false);
    expect(() => readFileSync(file)).toThrow();
  });

  it('takes the request context from the CLS', async () => {
    enable();
    const sut = new ForkAuditService(moduleRef);
    sut.onModuleInit();
    const cls = ClsServiceManager.getClsService();

    cls.run(() => {
      cls.set(CLS_ID, 'request-1');
      cls.set(CLS_REQ, {
        ip: '203.0.113.7',
        headers: { 'user-agent': 'ua' },
        user: { user: { id: 'user-1', email: 'u@example.com' }, session: { id: 'session-1' } },
      });
      sut.record({
        action: 'auth.lockout',
        outcome: 'denied',
        actor: { email: 'victim@example.com' },
        reason: 'too_many_failures',
      });
    });
    await sut.onApplicationShutdown();

    const events = readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(events[0]).toMatchObject({ action: 'audit.start', seq: 1 });
    expect(events[1]).toMatchObject({
      action: 'auth.lockout',
      outcome: 'denied',
      reason: 'too_many_failures',
      requestId: 'request-1',
      sourceIp: '203.0.113.7',
      userAgent: 'ua',
      actor: { userId: 'user-1', email: 'victim@example.com', sessionId: 'session-1' },
      seq: 2,
    });
  });

  it('returns synchronously and never throws', () => {
    enable();
    const sut = new ForkAuditService(moduleRef);
    const result = sut.record(null as never);
    expect(result).toBeUndefined();
  });
});
