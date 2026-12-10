import { readFileSync } from 'node:fs';
import z from 'zod';

const syslogFacilities = {
  kern: 0,
  user: 1,
  mail: 2,
  daemon: 3,
  auth: 4,
  syslog: 5,
  lpr: 6,
  news: 7,
  uucp: 8,
  cron: 9,
  authpriv: 10,
  ftp: 11,
  local0: 16,
  local1: 17,
  local2: 18,
  local3: 19,
  local4: 20,
  local5: 21,
  local6: 22,
  local7: 23,
} as const;

type SyslogFacilityName = keyof typeof syslogFacilities;

export type SyslogProtocol = 'udp' | 'tcp' | 'tls';

const integer = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
const absolutePath = z.string().regex(/^\//, 'must be an absolute path');
const printableAscii = z.string().regex(/^[!-~]{1,48}$/, 'must be 1 to 48 printable ASCII characters');

const schema = z.object({
  ALLAMIRO_AUDIT_ENABLED: z.stringbool().default(false),
  ALLAMIRO_AUDIT_STDOUT: z.stringbool().default(true),
  ALLAMIRO_AUDIT_FILE: absolutePath.optional(),
  ALLAMIRO_AUDIT_QUEUE_SIZE: integer(1, 1_000_000).default(10_000),
  ALLAMIRO_AUDIT_MAX_TARGETS: integer(1, 10_000).default(200),
  ALLAMIRO_AUDIT_API_KEY_SUCCESS_WINDOW_SECONDS: integer(0, 86_400).default(900),
  ALLAMIRO_AUDIT_SYSLOG_HOST: z.string().min(1).optional(),
  ALLAMIRO_AUDIT_SYSLOG_PORT: integer(1, 65_535).optional(),
  ALLAMIRO_AUDIT_SYSLOG_PROTOCOL: z.enum(['udp', 'tcp', 'tls']).default('udp'),
  ALLAMIRO_AUDIT_SYSLOG_FACILITY: z
    .enum(Object.keys(syslogFacilities) as [SyslogFacilityName, ...SyslogFacilityName[]])
    .default('authpriv'),
  ALLAMIRO_AUDIT_SYSLOG_APP_NAME: printableAscii.default('allamiro-photos'),
  ALLAMIRO_AUDIT_SYSLOG_HOSTNAME: printableAscii.optional(),
  ALLAMIRO_AUDIT_SYSLOG_TLS_CA_FILE: absolutePath.optional(),
  ALLAMIRO_AUDIT_SYSLOG_TLS_CERT_FILE: absolutePath.optional(),
  ALLAMIRO_AUDIT_SYSLOG_TLS_KEY_FILE: absolutePath.optional(),
  ALLAMIRO_AUDIT_SYSLOG_TLS_SERVERNAME: z.string().min(1).optional(),
  ALLAMIRO_AUDIT_WEBHOOK_URL: z.url({ protocol: /^https?$/ }).optional(),
  ALLAMIRO_AUDIT_WEBHOOK_SECRET: z.string().min(32, 'must be at least 32 characters').optional(),
  ALLAMIRO_AUDIT_WEBHOOK_TIMEOUT_MS: integer(100, 120_000).default(5000),
  ALLAMIRO_AUDIT_WEBHOOK_MAX_RETRIES: integer(0, 10).default(3),
  ALLAMIRO_AUDIT_WEBHOOK_BATCH_SIZE: integer(1, 1000).default(50),
});

type RawAuditEnv = z.output<typeof schema>;

const tlsVariables = [
  'ALLAMIRO_AUDIT_SYSLOG_TLS_CA_FILE',
  'ALLAMIRO_AUDIT_SYSLOG_TLS_CERT_FILE',
  'ALLAMIRO_AUDIT_SYSLOG_TLS_KEY_FILE',
  'ALLAMIRO_AUDIT_SYSLOG_TLS_SERVERNAME',
] as const;

const syslogVariables = ['ALLAMIRO_AUDIT_SYSLOG_PORT', 'ALLAMIRO_AUDIT_SYSLOG_HOSTNAME', ...tlsVariables] as const;

const checkSyslog = (env: RawAuditEnv, ctx: z.RefinementCtx) => {
  if (!env.ALLAMIRO_AUDIT_SYSLOG_HOST) {
    for (const variable of syslogVariables) {
      if (env[variable] !== undefined) {
        ctx.addIssue({ code: 'custom', path: [variable], message: 'requires ALLAMIRO_AUDIT_SYSLOG_HOST' });
      }
    }
    return;
  }

  if (env.ALLAMIRO_AUDIT_SYSLOG_PROTOCOL !== 'tls') {
    for (const variable of tlsVariables) {
      if (env[variable] !== undefined) {
        ctx.addIssue({ code: 'custom', path: [variable], message: 'requires ALLAMIRO_AUDIT_SYSLOG_PROTOCOL=tls' });
      }
    }
  }

  if (!!env.ALLAMIRO_AUDIT_SYSLOG_TLS_CERT_FILE === !!env.ALLAMIRO_AUDIT_SYSLOG_TLS_KEY_FILE) {
    return;
  }

  const missing = env.ALLAMIRO_AUDIT_SYSLOG_TLS_CERT_FILE
    ? 'ALLAMIRO_AUDIT_SYSLOG_TLS_KEY_FILE'
    : 'ALLAMIRO_AUDIT_SYSLOG_TLS_CERT_FILE';
  ctx.addIssue({ code: 'custom', path: [missing], message: 'a client certificate needs both a certificate and a key' });
};

const checkWebhook = (env: RawAuditEnv, ctx: z.RefinementCtx) => {
  if (env.ALLAMIRO_AUDIT_WEBHOOK_URL && !env.ALLAMIRO_AUDIT_WEBHOOK_SECRET) {
    ctx.addIssue({
      code: 'custom',
      path: ['ALLAMIRO_AUDIT_WEBHOOK_SECRET'],
      message: 'is required when ALLAMIRO_AUDIT_WEBHOOK_URL is set',
    });
  }

  if (!env.ALLAMIRO_AUDIT_WEBHOOK_URL && env.ALLAMIRO_AUDIT_WEBHOOK_SECRET) {
    ctx.addIssue({
      code: 'custom',
      path: ['ALLAMIRO_AUDIT_WEBHOOK_SECRET'],
      message: 'requires ALLAMIRO_AUDIT_WEBHOOK_URL',
    });
  }
};

const readTlsFile = (variable: (typeof tlsVariables)[number], path: string | undefined, ctx: z.RefinementCtx) => {
  if (!path) {
    return;
  }

  try {
    return readFileSync(path);
  } catch (error) {
    ctx.addIssue({ code: 'custom', path: [variable], message: `cannot read ${path}: ${(error as Error).message}` });
  }
};

export type AuditSyslogConfig = {
  host: string;
  port: number;
  protocol: SyslogProtocol;
  facility: number;
  appName: string;
  hostname?: string;
  tls: { ca?: Buffer; cert?: Buffer; key?: Buffer; servername?: string };
};

export type AuditWebhookConfig = {
  url: string;
  secret: string;
  timeoutMs: number;
  maxRetries: number;
  batchSize: number;
};

export type AuditConfig = {
  enabled: boolean;
  stdout: boolean;
  file?: string;
  queueSize: number;
  maxTargets: number;
  apiKeySuccessWindowMs: number;
  syslog?: AuditSyslogConfig;
  webhook?: AuditWebhookConfig;
};

const defaultSyslogPort = (protocol: SyslogProtocol) => (protocol === 'tls' ? 6514 : 514);

const toSyslogConfig = (env: RawAuditEnv, ctx: z.RefinementCtx): AuditSyslogConfig | undefined => {
  if (!env.ALLAMIRO_AUDIT_SYSLOG_HOST) {
    return;
  }

  const protocol = env.ALLAMIRO_AUDIT_SYSLOG_PROTOCOL;
  return {
    host: env.ALLAMIRO_AUDIT_SYSLOG_HOST,
    port: env.ALLAMIRO_AUDIT_SYSLOG_PORT ?? defaultSyslogPort(protocol),
    protocol,
    facility: syslogFacilities[env.ALLAMIRO_AUDIT_SYSLOG_FACILITY],
    appName: env.ALLAMIRO_AUDIT_SYSLOG_APP_NAME,
    hostname: env.ALLAMIRO_AUDIT_SYSLOG_HOSTNAME,
    tls: {
      ca: readTlsFile('ALLAMIRO_AUDIT_SYSLOG_TLS_CA_FILE', env.ALLAMIRO_AUDIT_SYSLOG_TLS_CA_FILE, ctx),
      cert: readTlsFile('ALLAMIRO_AUDIT_SYSLOG_TLS_CERT_FILE', env.ALLAMIRO_AUDIT_SYSLOG_TLS_CERT_FILE, ctx),
      key: readTlsFile('ALLAMIRO_AUDIT_SYSLOG_TLS_KEY_FILE', env.ALLAMIRO_AUDIT_SYSLOG_TLS_KEY_FILE, ctx),
      servername: env.ALLAMIRO_AUDIT_SYSLOG_TLS_SERVERNAME,
    },
  };
};

const toWebhookConfig = (env: RawAuditEnv): AuditWebhookConfig | undefined => {
  if (!env.ALLAMIRO_AUDIT_WEBHOOK_URL || !env.ALLAMIRO_AUDIT_WEBHOOK_SECRET) {
    return;
  }

  return {
    url: env.ALLAMIRO_AUDIT_WEBHOOK_URL,
    secret: env.ALLAMIRO_AUDIT_WEBHOOK_SECRET,
    timeoutMs: env.ALLAMIRO_AUDIT_WEBHOOK_TIMEOUT_MS,
    maxRetries: env.ALLAMIRO_AUDIT_WEBHOOK_MAX_RETRIES,
    batchSize: env.ALLAMIRO_AUDIT_WEBHOOK_BATCH_SIZE,
  };
};

export const auditEnvSchema = schema
  .superRefine((env, ctx) => {
    checkSyslog(env, ctx);
    checkWebhook(env, ctx);
  })
  .transform((env, ctx): AuditConfig => ({
    enabled: env.ALLAMIRO_AUDIT_ENABLED,
    stdout: env.ALLAMIRO_AUDIT_STDOUT,
    file: env.ALLAMIRO_AUDIT_FILE,
    queueSize: env.ALLAMIRO_AUDIT_QUEUE_SIZE,
    maxTargets: env.ALLAMIRO_AUDIT_MAX_TARGETS,
    apiKeySuccessWindowMs: env.ALLAMIRO_AUDIT_API_KEY_SUCCESS_WINDOW_SECONDS * 1000,
    syslog: toSyslogConfig(env, ctx),
    webhook: toWebhookConfig(env),
  }));
