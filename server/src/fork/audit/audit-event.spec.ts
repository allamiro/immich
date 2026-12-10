import { REDACTED, buildAuditEvent, emptyContext, redactDetails } from 'src/fork/audit/audit-event.js';

const options = { host: 'host-1', maxTargets: 3, now: new Date('2026-12-10T10:00:00.000Z'), id: 'event-1' };

describe('redactDetails', () => {
  it.each([
    'password',
    'newPassword',
    'pinCode',
    'secret',
    'accessToken',
    'key',
    'slug',
    'apiKey',
    'cookie',
    'authorization',
    'code',
    'codeVerifier',
  ])('redacts %s', (key) => {
    expect(redactDetails({ [key]: 'value' })).toEqual({ [key]: REDACTED });
  });

  it('redacts nested keys and keeps other values', () => {
    expect(redactDetails({ oauth: { clientSecret: 's', enabled: true }, list: [{ token: 't', id: 1 }] })).toEqual({
      oauth: { clientSecret: REDACTED, enabled: true },
      list: [{ token: REDACTED, id: 1 }],
    });
  });

  it('truncates long strings and drops non-finite numbers', () => {
    const result = redactDetails({ text: 'x'.repeat(2000), value: NaN });
    expect((result.text as string).length).toBe(1027);
    expect(result.value).toBeNull();
  });
});

describe('buildAuditEvent', () => {
  it('builds the full event shape', () => {
    const event = buildAuditEvent(
      {
        action: 'album.move_assets',
        outcome: 'success',
        targets: [{ type: 'album', id: 'album-1' }],
        details: { moved: 2 },
      },
      {
        actor: { userId: 'user-1', email: 'admin@example.com', sessionId: 'session-1' },
        sourceIp: '203.0.113.7',
        userAgent: 'curl/8',
        requestId: 'cid-1',
      },
      options,
    );

    expect(event).toEqual({
      timestamp: '2026-12-10T10:00:00.000Z',
      id: 'event-1',
      host: 'host-1',
      action: 'album.move_assets',
      outcome: 'success',
      reason: null,
      actor: {
        userId: 'user-1',
        email: 'admin@example.com',
        apiKeyId: null,
        sessionId: 'session-1',
        sharedLinkId: null,
      },
      sourceIp: '203.0.113.7',
      userAgent: 'curl/8',
      requestId: 'cid-1',
      targets: [{ type: 'album', id: 'album-1' }],
      details: { moved: 2 },
    });
  });

  it('lets the caller override the actor from the request', () => {
    const event = buildAuditEvent(
      { action: 'auth.lockout', outcome: 'denied', actor: { email: 'victim@example.com' } },
      { ...emptyContext(), actor: { userId: 'user-1' } },
      options,
    );
    expect(event.actor).toMatchObject({ userId: 'user-1', email: 'victim@example.com' });
  });

  it('deduplicates targets and caps their number', () => {
    const event = buildAuditEvent(
      {
        action: 'download.archive',
        outcome: 'success',
        targets: ['a', 'b', 'a', 'c', 'd', ''].map((id) => ({ type: 'asset' as const, id })),
      },
      emptyContext(),
      options,
    );
    expect(event.targets.map(({ id }) => id)).toEqual(['a', 'b', 'c']);
    expect(event.details).toEqual({ targetCount: 4, targetsTruncated: true });
  });

  it('redacts secret details', () => {
    const event = buildAuditEvent(
      { action: 'user.update', outcome: 'success', details: { password: 'hunter2', name: 'x' } },
      emptyContext(),
      options,
    );
    expect(JSON.stringify(event)).not.toContain('hunter2');
  });

  it('generates an id when none is given', () => {
    const event = buildAuditEvent({ action: 'auth.logout', outcome: 'success' }, emptyContext(), {
      host: 'h',
      maxTargets: 1,
    });
    expect(event.id).toMatch(/^[\da-f-]{36}$/);
  });
});
