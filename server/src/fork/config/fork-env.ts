import z from 'zod';
import { auditEnvSchema } from 'src/fork/config/audit.env.js';
import { loginProtectionEnvSchema } from 'src/fork/config/login-protection.env.js';
import { securityHeadersEnvSchema } from 'src/fork/config/security-headers.env.js';
import { sessionPolicyEnvSchema } from 'src/fork/config/session-policy.env.js';

const forkEnvSchemas = {
  audit: auditEnvSchema,
  loginProtection: loginProtectionEnvSchema,
  securityHeaders: securityHeadersEnvSchema,
  sessionPolicy: sessionPolicyEnvSchema,
};

type ForkEnvSchemas = typeof forkEnvSchemas;

export type ForkEnv = { [K in keyof ForkEnvSchemas]: z.output<ForkEnvSchemas[K]> };

export type RawEnv = Record<string, string | undefined>;

const describeIssue = (issue: z.core.$ZodIssue) => {
  const variable = issue.path.length > 0 ? issue.path.join('.') : 'environment';
  return `${variable}: ${issue.message}`;
};

export class ForkEnvError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid Allamiro Photos environment variables:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`);
    this.name = 'ForkEnvError';
  }
}

export const parseForkEnv = (env: RawEnv): ForkEnv => {
  const issues: string[] = [];
  const result: Partial<Record<keyof ForkEnvSchemas, unknown>> = {};

  for (const [section, schema] of Object.entries(forkEnvSchemas) as [keyof ForkEnvSchemas, z.ZodType][]) {
    const parsed = schema.safeParse(env);
    if (parsed.success) {
      result[section] = parsed.data;
    } else {
      issues.push(...parsed.error.issues.map((issue) => describeIssue(issue)));
    }
  }

  if (issues.length > 0) {
    throw new ForkEnvError(issues);
  }

  return result as ForkEnv;
};

let cached: ForkEnv | undefined;

export const getForkEnv = (): ForkEnv => {
  cached ??= parseForkEnv(process.env);
  return cached;
};

export const resetForkEnv = () => {
  cached = undefined;
};
