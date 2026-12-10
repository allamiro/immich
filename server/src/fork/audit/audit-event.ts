import { randomUUID } from 'node:crypto';
import {
  AuditAction,
  AuditActor,
  AuditDetailValue,
  AuditDetails,
  AuditEventInput,
  AuditOutcome,
  AuditTarget,
} from 'src/fork/audit/audit.types.js';
import { isSensitiveKey } from 'src/utils/request.js';

export const REDACTED = '[REDACTED]';

const maxStringLength = 1024;
const maxDepth = 6;
const maxArrayLength = 200;

const sensitiveExactKeys = new Set([
  'apikey',
  'authorization',
  'code',
  'cookie',
  'cookies',
  'key',
  'pin',
  'sessionkey',
  'sharekey',
  'slug',
]);

export const isSecretKey = (key: string) => isSensitiveKey(key) || sensitiveExactKeys.has(key.toLowerCase());

const truncate = (value: string) => (value.length > maxStringLength ? `${value.slice(0, maxStringLength)}...` : value);

const redactValue = (value: AuditDetailValue, depth: number): AuditDetailValue => {
  if (typeof value === 'string') {
    return truncate(value);
  }

  if (value === null || typeof value !== 'object') {
    return typeof value === 'number' && !Number.isFinite(value) ? null : value;
  }

  if (depth >= maxDepth) {
    return '[TRUNCATED]';
  }

  if (Array.isArray(value)) {
    return value.slice(0, maxArrayLength).map((item) => redactValue(item, depth + 1));
  }

  return redactDetails(value, depth + 1);
};

export const redactDetails = (details: AuditDetails | undefined, depth = 0): AuditDetails => {
  const result: AuditDetails = {};
  for (const [key, value] of Object.entries(details ?? {})) {
    if (value === undefined) {
      continue;
    }
    result[key] = isSecretKey(key) ? REDACTED : redactValue(value, depth);
  }
  return result;
};

export type AuditContext = {
  actor: AuditActor;
  sourceIp: string | null;
  userAgent: string | null;
  requestId: string | null;
};

export const emptyContext = (): AuditContext => ({ actor: {}, sourceIp: null, userAgent: null, requestId: null });

export type AuditEventBody = {
  timestamp: string;
  id: string;
  host: string;
  action: AuditAction;
  outcome: AuditOutcome;
  reason: string | null;
  actor: Required<{ [K in keyof AuditActor]: string | null }>;
  sourceIp: string | null;
  userAgent: string | null;
  requestId: string | null;
  targets: AuditTarget[];
  details: AuditDetails;
};

const asNullableString = (value: unknown) => (typeof value === 'string' && value.length > 0 ? truncate(value) : null);

const normalizeTargets = (targets: AuditTarget[] | undefined, maxTargets: number) => {
  const seen = new Set<string>();
  const unique: AuditTarget[] = [];
  for (const target of targets ?? []) {
    if (!target || typeof target.id !== 'string' || target.id.length === 0) {
      continue;
    }
    const key = `${target.type}:${target.id}`;
    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    unique.push({ type: target.type, id: truncate(target.id) });
  }

  return { targets: unique.slice(0, maxTargets), total: unique.length };
};

export const buildAuditEvent = (
  input: AuditEventInput,
  context: AuditContext,
  options: { host: string; maxTargets: number; now?: Date; id?: string },
): AuditEventBody => {
  const actor = { ...context.actor, ...input.actor };
  const { targets, total } = normalizeTargets(input.targets, options.maxTargets);
  const details = redactDetails(input.details);
  if (total > targets.length) {
    details.targetCount = total;
    details.targetsTruncated = true;
  }

  return {
    timestamp: (options.now ?? new Date()).toISOString(),
    id: options.id ?? randomUUID(),
    host: options.host,
    action: input.action,
    outcome: input.outcome,
    reason: asNullableString(input.reason),
    actor: {
      userId: asNullableString(actor.userId),
      email: asNullableString(actor.email),
      apiKeyId: asNullableString(actor.apiKeyId),
      sessionId: asNullableString(actor.sessionId),
      sharedLinkId: asNullableString(actor.sharedLinkId),
    },
    sourceIp: asNullableString(context.sourceIp),
    userAgent: asNullableString(context.userAgent),
    requestId: asNullableString(context.requestId),
    targets,
    details,
  };
};
