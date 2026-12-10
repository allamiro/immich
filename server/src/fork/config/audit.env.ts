import z from 'zod';

export const auditEnvSchema = z
  .object({
    ALLAMIRO_AUDIT_ENABLED: z.stringbool().default(false),
  })
  .transform((env) => ({
    enabled: env.ALLAMIRO_AUDIT_ENABLED,
  }));
