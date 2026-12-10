import { registerSchemas } from '@immich/nestjs-standard-schema';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { json } from 'body-parser';
import { ClsService } from 'nestjs-cls';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AlbumMoveController } from 'src/controllers/album-move.controller.js';
import { ApiKeyController } from 'src/controllers/api-key.controller.js';
import { AuthController } from 'src/controllers/auth.controller.js';
import { SharedLinkController } from 'src/controllers/shared-link.controller.js';
import { UserAdminController } from 'src/controllers/user-admin.controller.js';
import { verifyAuditLines } from 'src/fork/audit/audit-chain.js';
import { ForkAuditModule } from 'src/fork/audit/audit.module.js';
import { resetForkEnv } from 'src/fork/config/fork-env.js';
import { AuthGuard } from 'src/middleware/auth.guard.js';
import { GlobalExceptionFilter } from 'src/middleware/global-exception.filter.js';
import { GlobalValidationPipe } from 'src/middleware/global-validation.pipe.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { AlbumMoveService } from 'src/services/album-move.service.js';
import { ApiKeyService } from 'src/services/api-key.service.js';
import { AuthService } from 'src/services/auth.service.js';
import { SharedLinkService } from 'src/services/shared-link.service.js';
import { UserAdminService } from 'src/services/user-admin.service.js';
import { factory } from 'test/small.factory.js';
import { mockBaseService } from 'test/utils.js';

const controllers = [AlbumMoveController, ApiKeyController, AuthController, SharedLinkController, UserAdminController];
const user = { id: factory.uuid(), email: 'admin@example.com', isAdmin: true, name: 'Admin' };

describe('audit trail on the request path', () => {
  let dir: string;
  let file: string;
  let app: Awaited<ReturnType<typeof boot>>;
  const authService = { authenticate: vi.fn(), requireSetupAvailable: vi.fn(), login: vi.fn() };
  const albumMoveService = mockBaseService(AlbumMoveService);
  const apiKeyService = mockBaseService(ApiKeyService);
  const sharedLinkService = mockBaseService(SharedLinkService);
  const userAdminService = mockBaseService(UserAdminService);

  const boot = async () => {
    registerSchemas({ controllers });
    const moduleRef = await Test.createTestingModule({
      imports: [ForkAuditModule],
      controllers,
      providers: [
        { provide: APP_FILTER, useClass: GlobalExceptionFilter },
        { provide: APP_PIPE, useClass: GlobalValidationPipe },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: LoggingRepository, useValue: LoggingRepository.create() },
        { provide: ClsService, useValue: { getId: vi.fn() } },
        { provide: AuthService, useValue: authService },
        { provide: AlbumMoveService, useValue: albumMoveService },
        { provide: ApiKeyService, useValue: apiKeyService },
        { provide: SharedLinkService, useValue: sharedLinkService },
        { provide: UserAdminService, useValue: userAdminService },
      ],
    }).compile();
    const nest = moduleRef.createNestApplication({ bodyParser: false, routeResolutionStrategy: 'specificity' });
    nest.use(json());
    await nest.init();
    return nest;
  };

  const readEvents = async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    await app.close();
    const lines = readFileSync(file, 'utf8').trim().split('\n');
    return { lines, events: lines.map((line) => JSON.parse(line) as Record<string, any>) };
  };

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'audit-http-'));
    file = join(dir, 'audit.log');
    process.env.ALLAMIRO_AUDIT_ENABLED = 'true';
    process.env.ALLAMIRO_AUDIT_STDOUT = 'false';
    process.env.ALLAMIRO_AUDIT_FILE = file;
    resetForkEnv();
    for (const mock of [authService.authenticate, authService.login]) {
      mock.mockReset();
    }
    app = await boot();
  });

  afterEach(() => {
    delete process.env.ALLAMIRO_AUDIT_ENABLED;
    delete process.env.ALLAMIRO_AUDIT_STDOUT;
    delete process.env.ALLAMIRO_AUDIT_FILE;
    resetForkEnv();
    rmSync(dir, { recursive: true, force: true });
  });

  it('records Move to album with the actor, targets and outcome', async () => {
    const [sourceId, targetId, assetId] = [factory.uuid(), factory.uuid(), factory.uuid()];
    authService.authenticate.mockResolvedValue({ user, session: { id: 'session-1' } });
    albumMoveService.moveAssets.mockResolvedValue([{ id: assetId, success: true }]);

    const { status } = await request(app.getHttpServer())
      .put(`/albums/${sourceId}/assets/move`)
      .set('User-Agent', 'audit-test')
      .send({ targetAlbumId: targetId, assetIds: [assetId] });
    expect(status).toBe(200);

    const { events, lines } = await readEvents();
    expect(events.map(({ action }) => action)).toEqual(['audit.start', 'album.move_assets']);
    expect(events[1]).toMatchObject({
      outcome: 'success',
      actor: { userId: user.id, email: user.email, sessionId: 'session-1' },
      userAgent: 'audit-test',
      sourceIp: expect.stringMatching(/127\.0\.0\.1/),
      targets: [
        { type: 'album', id: sourceId },
        { type: 'album', id: targetId },
        { type: 'asset', id: assetId },
      ],
      details: { moved: 1, request: { method: 'PUT', route: '/albums/:id/assets/move', status: 200 } },
    });
    expect(verifyAuditLines(lines).ok).toBe(true);
  });

  it('records a validation failure on a mapped route', async () => {
    authService.authenticate.mockResolvedValue({ user, session: { id: 'session-1' } });

    const { status } = await request(app.getHttpServer())
      .put(`/albums/${factory.uuid()}/assets/move`)
      .send({ targetAlbumId: 'invalid', assetIds: [] });
    expect(status).toBe(400);

    const { events } = await readEvents();
    expect(events[1]).toMatchObject({ action: 'album.move_assets', outcome: 'failure', reason: 'bad_request' });
  });

  it('records a rejected API key that never reaches the handler, without the key', async () => {
    authService.authenticate.mockRejectedValue(new UnauthorizedException('Invalid API key'));

    const { status } = await request(app.getHttpServer()).get('/api-keys').set('x-api-key', 'not-a-real-key');
    expect(status).toBe(401);

    const { events, lines } = await readEvents();
    expect(events[1]).toMatchObject({
      action: 'auth.api_key',
      outcome: 'failure',
      details: { request: { route: '/api-keys', status: 401, credential: 'api_key' } },
    });
    expect(lines.join('\n')).not.toContain('not-a-real-key');
  });

  it('records a guard denial of an admin action', async () => {
    authService.authenticate.mockRejectedValue(new ForbiddenException('Forbidden'));
    const id = factory.uuid();

    const { status } = await request(app.getHttpServer())
      .delete(`/admin/users/${id}`)
      .set('Authorization', 'Bearer some-token')
      .send({ force: true });
    expect(status).toBe(403);

    const { events, lines } = await readEvents();
    expect(events[1]).toMatchObject({ action: 'user.delete', outcome: 'denied', targets: [{ type: 'user', id }] });
    expect(lines.join('\n')).not.toContain('some-token');
  });

  it('records successful API key use once per window', async () => {
    authService.authenticate.mockResolvedValue({ user, apiKey: { id: 'key-1', permissions: [] } });
    apiKeyService.getAll.mockResolvedValue([]);

    await request(app.getHttpServer()).get('/api-keys').set('x-api-key', 'valid-key');
    await request(app.getHttpServer()).get('/api-keys').set('x-api-key', 'valid-key');

    const { events } = await readEvents();
    expect(events.filter(({ action }) => action === 'auth.api_key')).toEqual([
      expect.objectContaining({ outcome: 'success', actor: expect.objectContaining({ apiKeyId: 'key-1' }) }),
    ]);
  });

  it('records API key creation without the secret', async () => {
    const id = factory.uuid();
    authService.authenticate.mockResolvedValue({ user, session: { id: 'session-1' } });
    apiKeyService.create.mockResolvedValue({ secret: 'the-new-secret', apiKey: { id } } as never);

    await request(app.getHttpServer())
      .post('/api-keys')
      .send({ name: 'backup', permissions: ['all'] });

    const { events, lines } = await readEvents();
    expect(events[1]).toMatchObject({
      action: 'api_key.create',
      outcome: 'success',
      targets: [{ type: 'api_key', id }],
    });
    expect(lines.join('\n')).not.toContain('the-new-secret');
  });

  it('records failed and successful password logins without the password or token', async () => {
    authService.login.mockRejectedValueOnce(new UnauthorizedException('Incorrect email or password'));
    authService.login.mockResolvedValueOnce({ accessToken: 'session-token', userId: user.id, userEmail: user.email });

    await request(app.getHttpServer()).post('/auth/login').send({ email: user.email, password: 'wrong-password' });
    await request(app.getHttpServer()).post('/auth/login').send({ email: user.email, password: 'right-password' });

    const { events, lines } = await readEvents();
    expect(events.slice(1)).toEqual([
      expect.objectContaining({
        action: 'auth.login',
        outcome: 'failure',
        actor: expect.objectContaining({ email: user.email, userId: null }),
      }),
      expect.objectContaining({
        action: 'auth.login',
        outcome: 'success',
        actor: expect.objectContaining({ userId: user.id }),
      }),
    ]);
    expect(lines.join('\n')).not.toMatch(/wrong-password|right-password|session-token/);
  });

  it('records shared link access with the shared link as actor', async () => {
    const sharedLinkId = factory.uuid();
    authService.authenticate.mockResolvedValue({ user, sharedLink: { id: sharedLinkId } });
    sharedLinkService.getMine.mockResolvedValue({ id: sharedLinkId } as never);

    await request(app.getHttpServer()).get('/shared-links/me').query({ key: 'link-key', password: 'link-password' });

    const { events, lines } = await readEvents();
    expect(events[1]).toMatchObject({
      action: 'shared_link.access',
      outcome: 'success',
      actor: { sharedLinkId },
      targets: [{ type: 'shared_link', id: sharedLinkId }],
    });
    expect(lines.join('\n')).not.toMatch(/link-key|link-password/);
  });
});
