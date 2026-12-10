import { LoginResponseDto, Permission, SharedLinkType, getConfig } from '@immich/sdk';
import { createUserDto } from 'src/fixtures.js';
import { app, asBearerAuth, dockerExec, immichAdmin, utils } from 'src/utils.js';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

const auditFile = '/data/audit/audit.log';

type AuditEvent = {
  id: string;
  timestamp: string;
  action: string;
  outcome: string;
  reason: string | null;
  actor: Record<string, string | null>;
  sourceIp: string | null;
  userAgent: string | null;
  requestId: string | null;
  targets: { type: string; id: string }[];
  details: Record<string, unknown>;
  chain: string;
  seq: number;
  prevHash: string;
  hash: string;
};

const readAuditLines = async () => {
  const { stdout } = await dockerExec([`cat ${auditFile} 2>/dev/null || true`]).promise;
  return stdout.split('\n').filter((line) => line.trim().length > 0);
};

const countAuditLines = async () => {
  const lines = await readAuditLines();
  return lines.length;
};

const readAuditText = async () => {
  const lines = await readAuditLines();
  return lines.join('\n');
};

const readAuditEvents = async (from = 0) => {
  const lines = await readAuditLines();
  return lines.slice(from).map((line) => JSON.parse(line) as AuditEvent);
};

const waitForEvents = async (from: number, match: (events: AuditEvent[]) => boolean) => {
  let events: AuditEvent[] = [];
  for (let attempt = 0; attempt < 50; attempt++) {
    events = await readAuditEvents(from);
    if (match(events)) {
      return events;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return events;
};

const find = (events: AuditEvent[], action: string, outcome: string) =>
  events.find((event) => event.action === action && event.outcome === outcome);

describe('audit trail', () => {
  let admin: LoginResponseDto;
  let user: LoginResponseDto;
  let start: number;

  beforeAll(async () => {
    await utils.resetDatabase();
    admin = await utils.adminSetup();
    user = await utils.userSetup(admin.accessToken, createUserDto.user1);
    start = await countAuditLines();
  });

  it('records security events with actor, source and targets, and never secrets', async () => {
    const correlationId = 'e2e-audit-correlation';
    await request(app)
      .post('/auth/login')
      .set('X-Correlation-ID', correlationId)
      .send({ email: createUserDto.user1.email, password: 'wrong-password-e2e' })
      .expect(401);
    await request(app)
      .post('/auth/login')
      .send({ email: createUserDto.user1.email, password: createUserDto.user1.password })
      .expect(201);

    const { apiKey, secret } = await utils.createApiKey(user.accessToken, [Permission.All]);
    await request(app).get('/albums').set('x-api-key', secret).expect(200);
    await request(app).get('/albums').set('x-api-key', 'not-a-valid-api-key-e2e').expect(401);
    await request(app).delete(`/api-keys/${apiKey.id}`).set(asBearerAuth(user.accessToken)).expect(204);

    const [asset1, asset2] = await Promise.all([
      utils.createAsset(user.accessToken),
      utils.createAsset(user.accessToken),
    ]);
    const source = await utils.createAlbum(user.accessToken, {
      albumName: 'audit source',
      assetIds: [asset1.id, asset2.id],
    });
    const target = await utils.createAlbum(user.accessToken, { albumName: 'audit target' });
    await request(app)
      .put(`/albums/${source.id}/assets/move`)
      .set(asBearerAuth(user.accessToken))
      .send({ targetAlbumId: target.id, assetIds: [asset1.id] })
      .expect(200);

    const sharedLink = await utils.createSharedLink(user.accessToken, {
      type: SharedLinkType.Album,
      albumId: target.id,
      password: 'shared-link-password-e2e',
    });
    const sharedLinkLogin = await request(app)
      .post('/shared-links/login')
      .query({ key: sharedLink.key })
      .send({ password: 'shared-link-password-e2e' })
      .expect(201);
    await request(app)
      .get('/shared-links/me')
      .query({ key: sharedLink.key })
      .set('Cookie', sharedLinkLogin.get('Set-Cookie') ?? [])
      .expect(200);
    await request(app)
      .get('/shared-links/me')
      .query({ key: `${sharedLink.key}foo` })
      .expect(401);

    const events = await waitForEvents(start, (items) => !!find(items, 'shared_link.access', 'failure'));

    const failedLogin = find(events, 'auth.login', 'failure');
    expect(failedLogin).toMatchObject({
      reason: 'unauthorized',
      requestId: correlationId,
      actor: { email: createUserDto.user1.email, userId: null },
      details: { method: 'password', request: { method: 'POST', route: '/auth/login', status: 401 } },
    });
    expect(failedLogin?.sourceIp).toBeTruthy();
    expect(failedLogin?.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(failedLogin?.id).toMatch(/^[\da-f-]{36}$/);

    expect(find(events, 'auth.login', 'success')).toMatchObject({
      actor: { userId: user.userId, email: createUserDto.user1.email },
      targets: [{ type: 'user', id: user.userId }],
    });

    expect(find(events, 'api_key.create', 'success')).toMatchObject({
      actor: { userId: user.userId },
      targets: [{ type: 'api_key', id: apiKey.id }],
    });
    expect(find(events, 'auth.api_key', 'success')).toMatchObject({
      actor: { apiKeyId: apiKey.id, userId: user.userId },
    });
    expect(find(events, 'auth.api_key', 'failure')).toMatchObject({
      reason: 'unauthorized',
      details: { request: { route: '/albums', status: 401, credential: 'api_key' } },
    });
    expect(find(events, 'api_key.delete', 'success')).toMatchObject({ targets: [{ type: 'api_key', id: apiKey.id }] });

    expect(find(events, 'album.move_assets', 'success')).toMatchObject({
      actor: { userId: user.userId },
      targets: [
        { type: 'album', id: source.id },
        { type: 'album', id: target.id },
        { type: 'asset', id: asset1.id },
      ],
      details: { moved: 1, failed: 0 },
    });

    expect(find(events, 'shared_link.create', 'success')).toMatchObject({
      targets: expect.arrayContaining([{ type: 'shared_link', id: sharedLink.id }]),
      details: { protected: true },
    });
    const accesses = events.filter((event) => event.action === 'shared_link.access' && event.outcome === 'success');
    expect(accesses).toEqual([
      expect.objectContaining({
        actor: expect.objectContaining({ sharedLinkId: sharedLink.id }),
        details: expect.objectContaining({ method: 'password' }),
      }),
      expect.objectContaining({
        actor: expect.objectContaining({ sharedLinkId: sharedLink.id }),
        targets: [{ type: 'shared_link', id: sharedLink.id }],
      }),
    ]);
    expect(find(events, 'shared_link.access', 'failure')).toMatchObject({ reason: 'unauthorized' });

    const text = await readAuditText();
    for (const secretValue of [
      'wrong-password-e2e',
      createUserDto.user1.password,
      secret,
      'not-a-valid-api-key-e2e',
      'shared-link-password-e2e',
      sharedLink.key,
      user.accessToken,
    ]) {
      expect(text).not.toContain(secretValue);
    }
  });

  it('records the changed settings keys but not their values', async () => {
    const before = await countAuditLines();
    const config = await getConfig({ headers: asBearerAuth(admin.accessToken) });
    await request(app)
      .put('/system-config')
      .set(asBearerAuth(admin.accessToken))
      .send({ ...config, oauth: { ...config.oauth, clientSecret: 'oauth-client-secret-e2e' } })
      .expect(200);

    const events = await waitForEvents(before, (items) => !!find(items, 'system_config.update', 'success'));
    expect(find(events, 'system_config.update', 'success')).toMatchObject({
      actor: { userId: admin.userId },
      targets: [{ type: 'system_config', id: 'system-config' }],
      details: {
        changedKeys: ['oauth.clientSecret'],
        request: { method: 'PUT', route: '/system-config', status: 200 },
      },
    });
    expect(await readAuditText()).not.toContain('oauth-client-secret-e2e');
  });

  it('records the reset-admin-password command', async () => {
    const before = await countAuditLines();
    const { child, promise } = immichAdmin(['reset-admin-password']);
    let data = '';
    child.stdout.on('data', (chunk) => {
      data += chunk;
      if (data.includes('Please choose a new password (optional)')) {
        child.stdin.write('\n');
      }
      if (data.includes('Invalidate existing sessions?')) {
        child.stdin.end('\n');
      }
    });
    const { exitCode, stdout } = await promise;
    expect(exitCode).toBe(0);
    const password = stdout.split('\n').at(-1)!.trim();

    const events = await waitForEvents(before, (items) => !!find(items, 'user.password_reset', 'success'));
    const reset = find(events, 'user.password_reset', 'success');
    expect(reset).toMatchObject({
      targets: [{ type: 'user', id: admin.userId }],
      details: { source: 'cli', command: 'reset-admin-password', randomlyGenerated: true },
    });
    const cliStart = events.find((event) => event.action === 'audit.start' && event.chain === reset?.chain);
    expect(cliStart?.seq).toBe(1);
    expect(await readAuditText()).not.toContain(password);
  });

  it('keeps every chain intact, as checked by the verify script in the container', async () => {
    const { exitCode, stdout } = await dockerExec([`allamiro-audit-verify ${auditFile}`]).promise;
    expect(stdout).toContain('OK:');
    expect(exitCode).toBe(0);
  });

  it('detects a modified, deleted or reordered event', async () => {
    const events = await readAuditEvents();
    const index = events.findIndex((event, i) => i > 0 && events[i + 1]?.chain === event.chain);
    expect(index).toBeGreaterThan(0);
    const line = index + 1;
    const copy = '/tmp/audit-tampered.log';
    const scenarios = [
      `sed '${line}s/"outcome":"[a-z]*"/"outcome":"edited"/' ${auditFile} > ${copy}`,
      `sed '${line}d' ${auditFile} > ${copy}`,
      `awk 'NR==${line}{held=$0; next} 1; NR==${line + 1}{print held}' ${auditFile} > ${copy}`,
    ];

    for (const scenario of scenarios) {
      const { exitCode, stdout } = await dockerExec([`${scenario} && allamiro-audit-verify ${copy}`]).promise;
      expect(stdout).toContain('BROKEN chain');
      expect(exitCode).toBe(1);
    }
  });
});
