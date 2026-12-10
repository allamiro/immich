import { Test, TestingModule } from '@nestjs/testing';
import { CLS_REQ, ClsServiceManager } from 'nestjs-cls';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IWorker } from 'src/constants.js';
import { SystemConfig } from 'src/dtos/config.dto.js';
import { ImmichWorker } from 'src/enum.js';
import { getAuditRequestState } from 'src/fork/audit/audit-request-state.js';
import { ForkAuditModule } from 'src/fork/audit/audit.module.js';
import { resetForkEnv } from 'src/fork/config/fork-env.js';
import { ConfigRepository } from 'src/repositories/config.repository.js';
import { EventRepository } from 'src/repositories/event.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';

const config = (enabled: boolean, clientSecret: string) =>
  ({ oauth: { enabled, clientSecret }, ffmpeg: { crf: 23 } }) as unknown as SystemConfig;

describe('ForkAuditListener', () => {
  let dir: string;
  let file: string;
  let moduleRef: TestingModule;

  const boot = async () => {
    moduleRef = await Test.createTestingModule({
      imports: [ForkAuditModule],
      providers: [
        EventRepository,
        ConfigRepository,
        { provide: IWorker, useValue: ImmichWorker.Api },
        { provide: LoggingRepository, useValue: LoggingRepository.create() },
      ],
    }).compile();
    await moduleRef.init();
    return moduleRef.get(EventRepository);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'audit-listener-'));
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

  it("is registered on upstream's event bus without editing the services list", async () => {
    const events = await boot();
    await events.emit('ConfigUpdate', { oldConfig: config(false, 'old'), newConfig: config(true, 'new') });
    await moduleRef.close();

    const lines = readFileSync(file, 'utf8').trim().split('\n');
    const event = JSON.parse(lines.at(-1)!);
    expect(event).toMatchObject({
      action: 'system_config.update',
      outcome: 'success',
      details: { changedKeys: ['oauth.clientSecret', 'oauth.enabled'] },
    });
    expect(lines.join('\n')).not.toMatch(/"old"|"new"/);
  });

  it('adds the changed keys to the current request instead of recording a second event', async () => {
    const events = await boot();
    const req = {};
    const cls = ClsServiceManager.getClsService();

    await cls.run(async () => {
      cls.set(CLS_REQ, req);
      await events.emit('ConfigUpdate', { oldConfig: config(false, 'a'), newConfig: config(false, 'b') });
    });
    await moduleRef.close();

    expect(getAuditRequestState(req).details).toEqual({ changedKeys: ['oauth.clientSecret'] });
    const actions = readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line).action);
    expect(actions).toEqual(['audit.start']);
  });

  it('is not registered when the audit trail is off', async () => {
    process.env.ALLAMIRO_AUDIT_ENABLED = 'false';
    resetForkEnv();
    const events = await boot();
    await events.emit('ConfigUpdate', { oldConfig: config(false, 'a'), newConfig: config(true, 'b') });
    await moduleRef.close();

    expect(() => readFileSync(file)).toThrow();
  });
});
