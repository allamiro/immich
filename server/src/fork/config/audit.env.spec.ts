import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ForkEnvError, parseForkEnv } from 'src/fork/config/fork-env.js';

const audit = (env: Record<string, string>) => parseForkEnv(env).audit;
const secret = 'a'.repeat(32);

describe('audit environment', () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'audit-env-'));
    writeFileSync(join(dir, 'ca.pem'), 'ca');
    writeFileSync(join(dir, 'cert.pem'), 'cert');
    writeFileSync(join(dir, 'key.pem'), 'key');
    return () => rmSync(dir, { recursive: true, force: true });
  });

  it('has safe defaults', () => {
    expect(audit({})).toEqual({
      enabled: false,
      stdout: true,
      file: undefined,
      queueSize: 10_000,
      maxTargets: 200,
      apiKeySuccessWindowMs: 900_000,
      syslog: undefined,
      webhook: undefined,
    });
  });

  it('reads every simple variable', () => {
    expect(
      audit({
        ALLAMIRO_AUDIT_ENABLED: 'true',
        ALLAMIRO_AUDIT_STDOUT: 'false',
        ALLAMIRO_AUDIT_FILE: '/data/audit/audit.log',
        ALLAMIRO_AUDIT_QUEUE_SIZE: '50',
        ALLAMIRO_AUDIT_MAX_TARGETS: '5',
        ALLAMIRO_AUDIT_API_KEY_SUCCESS_WINDOW_SECONDS: '0',
      }),
    ).toMatchObject({
      enabled: true,
      stdout: false,
      file: '/data/audit/audit.log',
      queueSize: 50,
      maxTargets: 5,
      apiKeySuccessWindowMs: 0,
    });
  });

  it.each([
    [{ ALLAMIRO_AUDIT_FILE: 'relative/audit.log' }, 'ALLAMIRO_AUDIT_FILE'],
    [{ ALLAMIRO_AUDIT_QUEUE_SIZE: '0' }, 'ALLAMIRO_AUDIT_QUEUE_SIZE'],
    [{ ALLAMIRO_AUDIT_QUEUE_SIZE: 'lots' }, 'ALLAMIRO_AUDIT_QUEUE_SIZE'],
    [{ ALLAMIRO_AUDIT_STDOUT: 'sometimes' }, 'ALLAMIRO_AUDIT_STDOUT'],
    [{ ALLAMIRO_AUDIT_SYSLOG_PORT: '514' }, 'ALLAMIRO_AUDIT_SYSLOG_PORT'],
    [{ ALLAMIRO_AUDIT_SYSLOG_HOST: 'siem', ALLAMIRO_AUDIT_SYSLOG_PORT: '70000' }, 'ALLAMIRO_AUDIT_SYSLOG_PORT'],
    [{ ALLAMIRO_AUDIT_SYSLOG_HOST: 'siem', ALLAMIRO_AUDIT_SYSLOG_PROTOCOL: 'http' }, 'ALLAMIRO_AUDIT_SYSLOG_PROTOCOL'],
    [
      { ALLAMIRO_AUDIT_SYSLOG_HOST: 'siem', ALLAMIRO_AUDIT_SYSLOG_FACILITY: 'local9' },
      'ALLAMIRO_AUDIT_SYSLOG_FACILITY',
    ],
    [
      { ALLAMIRO_AUDIT_SYSLOG_HOST: 'siem', ALLAMIRO_AUDIT_SYSLOG_APP_NAME: 'has space' },
      'ALLAMIRO_AUDIT_SYSLOG_APP_NAME',
    ],
    [
      { ALLAMIRO_AUDIT_SYSLOG_HOST: 'siem', ALLAMIRO_AUDIT_SYSLOG_TLS_SERVERNAME: 'siem' },
      'ALLAMIRO_AUDIT_SYSLOG_TLS_SERVERNAME',
    ],
    [{ ALLAMIRO_AUDIT_WEBHOOK_URL: 'https://siem.example/hook' }, 'ALLAMIRO_AUDIT_WEBHOOK_SECRET'],
    [
      { ALLAMIRO_AUDIT_WEBHOOK_URL: 'ftp://siem.example/hook', ALLAMIRO_AUDIT_WEBHOOK_SECRET: secret },
      'ALLAMIRO_AUDIT_WEBHOOK_URL',
    ],
    [
      { ALLAMIRO_AUDIT_WEBHOOK_URL: 'https://siem.example', ALLAMIRO_AUDIT_WEBHOOK_SECRET: 'short' },
      'ALLAMIRO_AUDIT_WEBHOOK_SECRET',
    ],
    [{ ALLAMIRO_AUDIT_WEBHOOK_SECRET: secret }, 'ALLAMIRO_AUDIT_WEBHOOK_SECRET'],
    [
      {
        ALLAMIRO_AUDIT_WEBHOOK_URL: 'https://siem.example',
        ALLAMIRO_AUDIT_WEBHOOK_SECRET: secret,
        ALLAMIRO_AUDIT_WEBHOOK_MAX_RETRIES: '11',
      },
      'ALLAMIRO_AUDIT_WEBHOOK_MAX_RETRIES',
    ],
  ])('rejects %o and names %s', (env, variable) => {
    expect(() => audit(env)).toThrow(ForkEnvError);
    expect(() => audit(env)).toThrow(new RegExp(`${variable}: `));
  });

  it('configures udp syslog with defaults', () => {
    expect(audit({ ALLAMIRO_AUDIT_SYSLOG_HOST: 'siem.example' }).syslog).toEqual({
      host: 'siem.example',
      port: 514,
      protocol: 'udp',
      facility: 10,
      appName: 'allamiro-photos',
      hostname: undefined,
      tls: { ca: undefined, cert: undefined, key: undefined, servername: undefined },
    });
  });

  it('configures tls syslog and reads the certificate files', () => {
    const syslog = audit({
      ALLAMIRO_AUDIT_SYSLOG_HOST: '10.0.0.5',
      ALLAMIRO_AUDIT_SYSLOG_PROTOCOL: 'tls',
      ALLAMIRO_AUDIT_SYSLOG_FACILITY: 'local3',
      ALLAMIRO_AUDIT_SYSLOG_TLS_CA_FILE: join(dir, 'ca.pem'),
      ALLAMIRO_AUDIT_SYSLOG_TLS_CERT_FILE: join(dir, 'cert.pem'),
      ALLAMIRO_AUDIT_SYSLOG_TLS_KEY_FILE: join(dir, 'key.pem'),
      ALLAMIRO_AUDIT_SYSLOG_TLS_SERVERNAME: 'siem.example',
    }).syslog;

    expect(syslog).toMatchObject({ port: 6514, protocol: 'tls', facility: 19 });
    expect(syslog?.tls.ca?.toString()).toBe('ca');
    expect(syslog?.tls.cert?.toString()).toBe('cert');
    expect(syslog?.tls.key?.toString()).toBe('key');
    expect(syslog?.tls.servername).toBe('siem.example');
  });

  it('requires both a client certificate and a key', () => {
    expect(() =>
      audit({
        ALLAMIRO_AUDIT_SYSLOG_HOST: 'siem',
        ALLAMIRO_AUDIT_SYSLOG_PROTOCOL: 'tls',
        ALLAMIRO_AUDIT_SYSLOG_TLS_CERT_FILE: join(dir, 'cert.pem'),
      }),
    ).toThrow(/ALLAMIRO_AUDIT_SYSLOG_TLS_KEY_FILE/);
  });

  it('names an unreadable certificate file', () => {
    expect(() =>
      audit({
        ALLAMIRO_AUDIT_SYSLOG_HOST: 'siem',
        ALLAMIRO_AUDIT_SYSLOG_PROTOCOL: 'tls',
        ALLAMIRO_AUDIT_SYSLOG_TLS_CA_FILE: join(dir, 'missing.pem'),
      }),
    ).toThrow(/ALLAMIRO_AUDIT_SYSLOG_TLS_CA_FILE: cannot read/);
  });

  it('configures the webhook', () => {
    expect(
      audit({
        ALLAMIRO_AUDIT_WEBHOOK_URL: 'https://siem.example/hook',
        ALLAMIRO_AUDIT_WEBHOOK_SECRET: secret,
        ALLAMIRO_AUDIT_WEBHOOK_TIMEOUT_MS: '2000',
        ALLAMIRO_AUDIT_WEBHOOK_MAX_RETRIES: '1',
        ALLAMIRO_AUDIT_WEBHOOK_BATCH_SIZE: '10',
      }).webhook,
    ).toEqual({ url: 'https://siem.example/hook', secret, timeoutMs: 2000, maxRetries: 1, batchSize: 10 });
  });

  it('does not put the webhook secret in the error message', () => {
    expect(() =>
      audit({
        ALLAMIRO_AUDIT_WEBHOOK_URL: 'not a url',
        ALLAMIRO_AUDIT_WEBHOOK_SECRET: 'super-secret-value-that-is-long-enough',
      }),
    ).not.toThrow(/super-secret-value/);
  });
});
