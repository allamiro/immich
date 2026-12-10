import { Request } from 'express';
import { AuthDto } from 'src/dtos/auth.dto.js';
import { buildHttpAuditEvents, getCredential, normalizeRoute } from 'src/fork/audit/audit-http.js';
import { getAuditRequestState } from 'src/fork/audit/audit-request-state.js';
import { RouteAuditContext } from 'src/fork/audit/audit-routes.js';

const user = { id: 'user-1', email: 'admin@example.com' };

const context = (overrides: Partial<RouteAuditContext>): RouteAuditContext => ({
  method: 'GET',
  route: '/',
  status: 200,
  aborted: false,
  params: {},
  body: {},
  response: undefined,
  auth: undefined,
  state: { handled: true, details: {} },
  ...overrides,
});

const build = (ctx: RouteAuditContext, credential?: Parameters<typeof buildHttpAuditEvents>[1], record = true) =>
  buildHttpAuditEvents(ctx, credential, () => record);

describe('normalizeRoute', () => {
  it.each([
    ['/api/albums/:id', '/albums/:id'],
    ['/albums/:id', '/albums/:id'],
    ['/api/assets/', '/assets'],
    [undefined, undefined],
  ])('normalizes %s', (path, expected) => {
    expect(normalizeRoute(path)).toBe(expected);
  });
});

const req = (
  headers: Record<string, string>,
  query: Record<string, string> = {},
  cookies: Record<string, string> = {},
) => ({ headers, query, cookies }) as unknown as Request;

describe('getCredential', () => {
  it.each([
    [req({ 'x-api-key': 'k' }), 'api_key'],
    [req({}, { apiKey: 'k' }), 'api_key'],
    [req({ authorization: 'Bearer t' }), 'session'],
    [req({ 'x-immich-user-token': 't' }), 'session'],
    [req({}, {}, { immich_access_token: 't' }), 'session'],
    [req({}, { key: 'k' }), 'shared_link'],
    [req({ 'x-immich-share-slug': 's' }), 'shared_link'],
    [req({ 'x-api-key': 'k', authorization: 'Bearer t' }), 'session'],
    [req({}), undefined],
  ])('classifies %o as %s', (request, credential) => {
    expect(getCredential(request)).toBe(credential);
  });
});

describe('buildHttpAuditEvents', () => {
  it('records a successful Move to album with every target', () => {
    const events = build(
      context({
        method: 'PUT',
        route: '/albums/:id/assets/move',
        params: { id: 'album-1' },
        body: { targetAlbumId: 'album-2', assetIds: ['asset-1', 'asset-2'] },
        response: [
          { id: 'asset-1', success: true },
          { id: 'asset-2', success: false, error: 'no_permission' },
        ],
        auth: { user, session: { id: 'session-1' } } as AuthDto,
      }),
    );

    expect(events).toEqual([
      {
        action: 'album.move_assets',
        outcome: 'success',
        reason: undefined,
        targets: [
          { type: 'album', id: 'album-1' },
          { type: 'album', id: 'album-2' },
          { type: 'asset', id: 'asset-1' },
          { type: 'asset', id: 'asset-2' },
        ],
        details: {
          sourceAlbumId: 'album-1',
          targetAlbumId: 'album-2',
          requested: 2,
          moved: 1,
          failed: 1,
          request: { method: 'PUT', route: '/albums/:id/assets/move', status: 200 },
        },
      },
    ]);
  });

  it('records a failed password login with the attempted email but not the password', () => {
    const [event] = build(
      context({
        method: 'POST',
        route: '/auth/login',
        status: 401,
        body: { email: 'admin@example.com', password: 'hunter2' },
      }),
    );

    expect(event).toMatchObject({
      action: 'auth.login',
      outcome: 'failure',
      reason: 'unauthorized',
      actor: { email: 'admin@example.com' },
      details: { method: 'password' },
    });
    expect(JSON.stringify(event)).not.toContain('hunter2');
  });

  it('records a successful login with the user from the response and never the token', () => {
    const [event] = build(
      context({
        method: 'POST',
        route: '/auth/login',
        status: 201,
        body: { email: 'admin@example.com', password: 'hunter2' },
        response: { accessToken: 'secret-token', userId: 'user-1', userEmail: 'admin@example.com' },
      }),
    );

    expect(event).toMatchObject({ outcome: 'success', actor: { userId: 'user-1', email: 'admin@example.com' } });
    expect(JSON.stringify(event)).not.toMatch(/secret-token|hunter2/);
  });

  it('records the id of a new API key and never its secret', () => {
    const [event] = build(
      context({
        method: 'POST',
        route: '/api-keys',
        status: 201,
        body: { name: 'backup', permissions: ['asset.read'] },
        response: { secret: 'api-key-secret', apiKey: { id: 'key-1' } },
      }),
    );

    expect(event).toMatchObject({
      action: 'api_key.create',
      targets: [{ type: 'api_key', id: 'key-1' }],
      details: { name: 'backup', permissions: ['asset.read'] },
    });
    expect(JSON.stringify(event)).not.toContain('api-key-secret');
  });

  it('records a shared link without its password or slug', () => {
    const [event] = build(
      context({
        method: 'POST',
        route: '/shared-links',
        status: 201,
        body: { type: 'ALBUM', albumId: 'album-1', password: 'link-password', slug: 'secret-slug' },
        response: { id: 'link-1', key: 'link-key' },
      }),
    );

    expect(event).toMatchObject({
      action: 'shared_link.create',
      targets: [
        { type: 'shared_link', id: 'link-1' },
        { type: 'album', id: 'album-1' },
      ],
      details: { type: 'ALBUM', protected: true },
    });
    expect(JSON.stringify(event)).not.toMatch(/link-password|secret-slug|link-key/);
  });

  it('flags an admin role change and a password reset on a user update', () => {
    const events = build(
      context({
        method: 'PUT',
        route: '/admin/users/:id',
        params: { id: 'user-2' },
        body: { isAdmin: true, password: 'new-password', name: 'x' },
        state: { handled: true, previousIsAdmin: false, details: {} },
      }),
    );

    expect(events.map(({ action }) => action)).toEqual([
      'user.update',
      'user.admin_role_change',
      'user.password_reset',
    ]);
    expect(events[0].details).toMatchObject({ changedFields: ['isAdmin', 'name', 'password'] });
    expect(events[1].details).toMatchObject({ isAdmin: true, previousIsAdmin: false });
    expect(JSON.stringify(events)).not.toContain('new-password');
  });

  it('does not flag a role change when isAdmin did not change', () => {
    const events = build(
      context({
        method: 'PATCH',
        route: '/admin/users/:id',
        params: { id: 'user-2' },
        body: { isAdmin: true },
        state: { handled: true, previousIsAdmin: true, details: {} },
      }),
    );
    expect(events.map(({ action }) => action)).toEqual(['user.update']);
  });

  it.each([
    [false, 'user.trash'],
    [true, 'user.delete'],
  ])('maps a user delete with force=%s to %s', (force, action) => {
    const [event] = build(
      context({ method: 'DELETE', route: '/admin/users/:id', params: { id: 'user-2' }, body: { force } }),
    );
    expect(event.action).toBe(action);
  });

  it.each([
    [false, 'asset.trash'],
    [true, 'asset.delete'],
  ])('maps an asset delete with force=%s to %s', (force, action) => {
    const [event] = build(context({ method: 'DELETE', route: '/assets', body: { ids: ['a', 'b'], force } }));
    expect(event).toMatchObject({ action, targets: [{ id: 'a' }, { id: 'b' }] });
  });

  it('reads archive asset ids sent as a comma separated form field', () => {
    const [event] = build(context({ method: 'POST', route: '/download/archive', body: { assetIds: 'a,b' } }));
    expect(event).toMatchObject({ action: 'download.archive', details: { assetCount: 2 } });
  });

  it('adds the changed config keys from the ConfigUpdate listener', () => {
    const [event] = build(
      context({
        method: 'PUT',
        route: '/admin/config',
        state: { handled: true, details: { changedKeys: ['oauth.clientSecret', 'oauth.enabled'] } },
      }),
    );
    expect(event).toMatchObject({
      action: 'system_config.update',
      details: { changedKeys: ['oauth.clientSecret', 'oauth.enabled'] },
    });
  });

  it('records a rejected API key on any route', () => {
    const events = build(
      context({ method: 'GET', route: '/albums', status: 401, state: { handled: false, details: {} } }),
      'api_key',
    );
    expect(events).toEqual([
      {
        action: 'auth.api_key',
        outcome: 'failure',
        reason: 'unauthorized',
        details: { request: { method: 'GET', route: '/albums', status: 401, credential: 'api_key' } },
      },
    ]);
  });

  it('records a rejected session token and a rejected shared link', () => {
    const unhandled = { state: { handled: false, details: {} }, status: 401 };
    expect(build(context({ ...unhandled, route: '/albums' }), 'session')[0].action).toBe('auth.session_token');
    expect(build(context({ ...unhandled, route: '/shared-links/me' }), 'shared_link')[0].action).toBe(
      'shared_link.access',
    );
  });

  it('ignores anonymous requests to protected routes', () => {
    expect(build(context({ status: 401, route: '/albums', state: { handled: false, details: {} } }))).toEqual([]);
  });

  it('records a mapped action denied by the guard', () => {
    const [event] = build(
      context({
        method: 'DELETE',
        route: '/admin/users/:id',
        params: { id: 'user-2' },
        status: 403,
        state: { handled: false, details: {} },
      }),
      'session',
    );
    expect(event).toMatchObject({ action: 'user.trash', outcome: 'denied', reason: 'forbidden' });
  });

  it('records a denied API key permission on an unmapped route', () => {
    const [event] = build(
      context({ route: '/albums', status: 403, state: { handled: false, details: {} } }),
      'api_key',
    );
    expect(event).toMatchObject({ action: 'auth.api_key', outcome: 'denied' });
  });

  it('records successful API key use when the dedupe window allows it', () => {
    const ctx = context({
      route: '/albums',
      status: 404,
      auth: { user, apiKey: { id: 'key-1' } } as AuthDto,
    });
    expect(build(ctx, 'api_key', true)).toEqual([
      {
        action: 'auth.api_key',
        outcome: 'success',
        reason: undefined,
        details: { request: { method: 'GET', route: '/albums', status: 404 } },
      },
    ]);
    expect(build(ctx, 'api_key', false)).toEqual([]);
  });

  it('records nothing for unmapped routes', () => {
    expect(build(context({ route: '/server/ping' }))).toEqual([]);
  });

  it('marks an aborted download as a failure', () => {
    const [event] = build(context({ route: '/assets/:id/original', params: { id: 'asset-1' }, aborted: true }));
    expect(event).toMatchObject({ action: 'download.original', outcome: 'failure', reason: 'client_aborted' });
  });
});

describe('getAuditRequestState', () => {
  it('keeps one state per request', () => {
    const req = {};
    getAuditRequestState(req).handled = true;
    expect(getAuditRequestState(req).handled).toBe(true);
    expect(getAuditRequestState({}).handled).toBe(false);
  });
});
