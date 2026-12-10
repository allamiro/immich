import { ForkEnvError, getForkEnv, parseForkEnv, resetForkEnv } from 'src/fork/config/fork-env.js';

describe('parseForkEnv', () => {
  it('keeps every feature off when no variable is set', () => {
    expect(parseForkEnv({})).toEqual({
      audit: expect.objectContaining({ enabled: false }),
      loginProtection: {},
      securityHeaders: {},
      sessionPolicy: {},
    });
  });

  it('turns the audit trail on', () => {
    expect(parseForkEnv({ ALLAMIRO_AUDIT_ENABLED: 'true' }).audit.enabled).toBe(true);
  });

  it('accepts false explicitly', () => {
    expect(parseForkEnv({ ALLAMIRO_AUDIT_ENABLED: 'false' }).audit.enabled).toBe(false);
  });

  it('names the variable that failed validation', () => {
    expect(() => parseForkEnv({ ALLAMIRO_AUDIT_ENABLED: 'maybe' })).toThrow(ForkEnvError);
    expect(() => parseForkEnv({ ALLAMIRO_AUDIT_ENABLED: 'maybe' })).toThrow(/ALLAMIRO_AUDIT_ENABLED/);
  });

  it('ignores variables that belong to other software', () => {
    expect(parseForkEnv({ IMMICH_LOG_LEVEL: 'verbose', ALLAMIRO_UNRELATED: 'x' }).audit.enabled).toBe(false);
  });
});

describe('getForkEnv', () => {
  const original = process.env.ALLAMIRO_AUDIT_ENABLED;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.ALLAMIRO_AUDIT_ENABLED;
    } else {
      process.env.ALLAMIRO_AUDIT_ENABLED = original;
    }
    resetForkEnv();
  });

  it('reads process.env once and returns the same object afterwards', () => {
    resetForkEnv();
    process.env.ALLAMIRO_AUDIT_ENABLED = 'true';
    const first = getForkEnv();
    process.env.ALLAMIRO_AUDIT_ENABLED = 'false';

    expect(getForkEnv()).toBe(first);
    expect(first.audit.enabled).toBe(true);
  });

  it('throws a clear error for an invalid process environment', () => {
    resetForkEnv();
    process.env.ALLAMIRO_AUDIT_ENABLED = 'nope';

    expect(() => getForkEnv()).toThrow(/ALLAMIRO_AUDIT_ENABLED/);
  });
});
