import { AuthDto } from 'src/dtos/auth.dto.js';
import { AuditRequestState } from 'src/fork/audit/audit-request-state.js';
import {
  AuditAction,
  AuditEventInput,
  AuditOutcome,
  AuditTarget,
  AuditTargetType,
} from 'src/fork/audit/audit.types.js';

export type RouteAuditContext = {
  method: string;
  route: string;
  status: number;
  aborted: boolean;
  params: Record<string, unknown>;
  body: Record<string, unknown>;
  response: unknown;
  auth?: AuthDto;
  state: AuditRequestState;
};

export type RouteAuditEvent = Omit<AuditEventInput, 'outcome' | 'reason'> & {
  outcome?: AuditOutcome;
  reason?: string | null;
};

type RouteRule = (ctx: RouteAuditContext) => RouteAuditEvent | RouteAuditEvent[];

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

export const str = (value: unknown) => (typeof value === 'string' && value.length > 0 ? value : undefined);

const bool = (value: unknown) => (typeof value === 'boolean' ? value : undefined);

export const idList = (value: unknown): string[] => {
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
};

const target = (type: AuditTargetType, id: unknown): AuditTarget[] => {
  const value = str(id);
  return value ? [{ type, id: value }] : [];
};

const assetTargets = (ids: unknown): AuditTarget[] => idList(ids).map((id) => ({ type: 'asset', id }));

const param = (ctx: RouteAuditContext, name: string) => str(ctx.params[name]);
const body = (ctx: RouteAuditContext, name: string) => ctx.body[name];
const response = (ctx: RouteAuditContext) => asRecord(ctx.response);
const isSuccess = (ctx: RouteAuditContext) => ctx.status < 400 && !ctx.aborted;

const login =
  (method: string): RouteRule =>
  (ctx) => {
    const result = response(ctx);
    return {
      action: 'auth.login',
      actor: isSuccess(ctx)
        ? { userId: str(result.userId), email: str(result.userEmail) }
        : { email: str(body(ctx, 'email')) },
      targets: target('user', result.userId),
      details: { method },
    };
  };

const simple =
  (action: AuditAction, targetType?: AuditTargetType): RouteRule =>
  (ctx) => ({
    action,
    targets: targetType ? target(targetType, param(ctx, 'id')) : [],
  });

const selfTarget = (ctx: RouteAuditContext) => target('user', ctx.auth?.user?.id);

const pinCodeChange =
  (operation: string): RouteRule =>
  (ctx) => ({ action: 'auth.pin_code_change', targets: selfTarget(ctx), details: { operation } });

const userUpdate = (ctx: RouteAuditContext, userId: string | undefined, self: boolean): RouteAuditEvent[] => {
  const userTarget = target('user', userId);
  const changedFields = Object.keys(ctx.body).toSorted();
  const events: RouteAuditEvent[] = [{ action: 'user.update', targets: userTarget, details: { changedFields } }];

  const isAdmin = bool(body(ctx, 'isAdmin'));
  if (isAdmin !== undefined && isAdmin !== ctx.state.previousIsAdmin) {
    events.push({
      action: 'user.admin_role_change',
      targets: userTarget,
      details: { isAdmin, previousIsAdmin: ctx.state.previousIsAdmin ?? null },
    });
  }

  if (str(body(ctx, 'password'))) {
    events.push({
      action: self ? 'auth.password_change' : 'user.password_reset',
      targets: userTarget,
      details: { mustChangeAtNextLogin: bool(body(ctx, 'shouldChangePassword')) ?? null },
    });
  }

  if (body(ctx, 'pinCode') !== undefined && !self) {
    events.push({ action: 'auth.pin_code_change', targets: userTarget, details: { operation: 'admin_reset' } });
  }

  return events;
};

const configUpdate: RouteRule = (ctx) => ({
  action: 'system_config.update',
  targets: [{ type: 'system_config', id: 'system-config' }],
  details: { ...ctx.state.details },
});

const albumUsers = (value: unknown) =>
  (Array.isArray(value) ? value : []).map((item) => asRecord(item)).filter((item) => str(item.userId));

const apiKeyUpdate = simple('api_key.update', 'api_key');
const adminUserUpdate: RouteRule = (ctx) => userUpdate(ctx, param(ctx, 'id'), false);
const selfUserUpdate: RouteRule = (ctx) => userUpdate(ctx, ctx.auth?.user?.id, true);

export const auditRoutes: Record<string, RouteRule> = {
  'POST /auth/login': login('password'),
  'POST /auth/exchange': login('app_code'),
  'POST /oauth/callback': login('oauth'),
  'POST /passkeys/authentication/finish': login('passkey'),
  'POST /auth/logout': (ctx) => ({ action: 'auth.logout', targets: target('session', ctx.auth?.session?.id) }),
  'POST /auth/admin-sign-up': (ctx) => ({
    action: 'auth.admin_sign_up',
    actor: { email: str(body(ctx, 'email')), userId: str(response(ctx).id) },
    targets: target('user', response(ctx).id),
  }),
  'POST /auth/change-password': (ctx) => ({
    action: 'auth.password_change',
    targets: selfTarget(ctx),
    details: { invalidateSessions: bool(body(ctx, 'invalidateSessions')) ?? false },
  }),
  'POST /auth/pin-code': pinCodeChange('setup'),
  'PUT /auth/pin-code': pinCodeChange('change'),
  'DELETE /auth/pin-code': pinCodeChange('reset'),
  'POST /auth/session/unlock': (ctx) => ({
    action: 'auth.session_unlock',
    targets: target('session', ctx.auth?.session?.id),
    details: { method: str(body(ctx, 'pinCode')) ? 'pin_code' : 'password' },
  }),
  'POST /auth/session/lock': (ctx) => ({ action: 'session.lock', targets: target('session', ctx.auth?.session?.id) }),
  'POST /oauth/link': (ctx) => ({ action: 'auth.oauth_link', targets: selfTarget(ctx) }),
  'POST /oauth/unlink': (ctx) => ({ action: 'auth.oauth_unlink', targets: selfTarget(ctx) }),
  'POST /admin/auth/unlink-all': simple('auth.oauth_unlink_all'),
  'POST /passkeys/registration/finish': (ctx) => ({
    action: 'auth.passkey_register',
    targets: target('passkey', response(ctx).id),
  }),
  'DELETE /passkeys/:id': simple('auth.passkey_delete', 'passkey'),

  'POST /sessions': (ctx) => ({ action: 'session.create', targets: target('session', response(ctx).id) }),
  'DELETE /sessions': simple('session.revoke_all'),
  'DELETE /sessions/:id': simple('session.revoke', 'session'),
  'POST /sessions/:id/lock': simple('session.lock', 'session'),

  'POST /api-keys': (ctx) => ({
    action: 'api_key.create',
    targets: target('api_key', asRecord(response(ctx).apiKey).id),
    details: {
      name: str(body(ctx, 'name')) ?? null,
      permissions: idList(body(ctx, 'permissions')),
    },
  }),
  'PUT /api-keys/:id': apiKeyUpdate,
  'PATCH /api-keys/:id': apiKeyUpdate,
  'POST /api-keys/:id/rotate': simple('api_key.rotate', 'api_key'),
  'DELETE /api-keys/:id': simple('api_key.delete', 'api_key'),

  'POST /admin/users': (ctx) => ({
    action: 'user.create',
    targets: target('user', response(ctx).id),
    details: { email: str(body(ctx, 'email')) ?? null, isAdmin: bool(body(ctx, 'isAdmin')) ?? false },
  }),
  'PUT /admin/users/:id': adminUserUpdate,
  'PATCH /admin/users/:id': adminUserUpdate,
  'DELETE /admin/users/:id': (ctx) => {
    const force = bool(body(ctx, 'force')) ?? false;
    return {
      action: force ? 'user.delete' : 'user.trash',
      targets: target('user', param(ctx, 'id')),
      details: { force },
    };
  },
  'POST /admin/users/:id/restore': simple('user.restore', 'user'),
  'PUT /users/me': selfUserUpdate,
  'PATCH /users/me': selfUserUpdate,

  'PUT /system-config': configUpdate,
  'PUT /admin/config': configUpdate,
  'PATCH /admin/config': configUpdate,

  'POST /shared-links': (ctx) => ({
    action: 'shared_link.create',
    targets: [
      ...target('shared_link', response(ctx).id),
      ...target('album', body(ctx, 'albumId')),
      ...assetTargets(body(ctx, 'assetIds')),
    ],
    details: {
      type: str(body(ctx, 'type')) ?? null,
      allowDownload: bool(body(ctx, 'allowDownload')) ?? null,
      allowUpload: bool(body(ctx, 'allowUpload')) ?? null,
      expiresAt: str(body(ctx, 'expiresAt')) ?? null,
      protected: !!str(body(ctx, 'password')),
    },
  }),
  'PATCH /shared-links/:id': (ctx) => ({
    action: 'shared_link.update',
    targets: target('shared_link', param(ctx, 'id')),
    details: { changedFields: Object.keys(ctx.body).toSorted() },
  }),
  'DELETE /shared-links/:id': simple('shared_link.delete', 'shared_link'),
  'GET /shared-links/me': (ctx) => ({
    action: 'shared_link.access',
    targets: target('shared_link', ctx.auth?.sharedLink?.id),
  }),
  'POST /shared-links/login': (ctx) => ({
    action: 'shared_link.access',
    targets: target('shared_link', ctx.auth?.sharedLink?.id),
    details: { method: 'password' },
  }),

  'PUT /albums/:id/users': (ctx) => {
    const users = albumUsers(body(ctx, 'albumUsers'));
    return {
      action: 'album.user_add',
      targets: [...target('album', param(ctx, 'id')), ...users.flatMap((user) => target('user', user.userId))],
      details: { roles: users.map((user) => ({ userId: String(user.userId), role: str(user.role) ?? null })) },
    };
  },
  'PUT /albums/:id/user/:userId': (ctx) => ({
    action: 'album.user_role_change',
    targets: [...target('album', param(ctx, 'id')), ...target('user', param(ctx, 'userId'))],
    details: { role: str(body(ctx, 'role')) ?? null },
  }),
  'DELETE /albums/:id/user/:userId': (ctx) => ({
    action: 'album.user_remove',
    targets: [...target('album', param(ctx, 'id')), ...target('user', param(ctx, 'userId'))],
  }),
  'PUT /albums/:id/assets/move': (ctx) => {
    const results = Array.isArray(ctx.response) ? ctx.response.map((item) => asRecord(item)) : [];
    const assetIds = idList(body(ctx, 'assetIds'));
    return {
      action: 'album.move_assets',
      targets: [
        ...target('album', param(ctx, 'id')),
        ...target('album', body(ctx, 'targetAlbumId')),
        ...assetTargets(assetIds),
      ],
      details: {
        sourceAlbumId: param(ctx, 'id') ?? null,
        targetAlbumId: str(body(ctx, 'targetAlbumId')) ?? null,
        requested: assetIds.length,
        moved: results.filter((item) => item.success === true).length,
        failed: results.filter((item) => item.success === false).length,
      },
    };
  },

  'DELETE /assets': (ctx) => {
    const force = bool(body(ctx, 'force')) ?? false;
    return {
      action: force ? 'asset.delete' : 'asset.trash',
      targets: assetTargets(body(ctx, 'ids')),
      details: { force },
    };
  },
  'POST /trash/empty': (ctx) => ({
    action: 'asset.delete',
    targets: selfTarget(ctx),
    details: {
      emptyTrash: true,
      count: typeof response(ctx).count === 'number' ? (response(ctx).count as number) : null,
    },
  }),
  'POST /trash/restore': (ctx) => ({
    action: 'asset.restore',
    targets: selfTarget(ctx),
    details: { all: true, count: typeof response(ctx).count === 'number' ? (response(ctx).count as number) : null },
  }),
  'POST /trash/restore/assets': (ctx) => ({ action: 'asset.restore', targets: assetTargets(body(ctx, 'ids')) }),

  'POST /download/archive': (ctx) => ({
    action: 'download.archive',
    targets: assetTargets(body(ctx, 'assetIds')),
    details: { assetCount: idList(body(ctx, 'assetIds')).length },
  }),
  'GET /assets/:id/original': simple('download.original', 'asset'),
  'GET /asset-files/:id/download': simple('download.original', 'asset_file'),

  'POST /libraries/:id/scan': simple('library.scan', 'library'),
};

export const auditRouteKeys = Object.keys(auditRoutes);

export const outcomeForStatus = (status: number, aborted: boolean): AuditOutcome => {
  if (aborted || status >= 400) {
    return status === 403 ? 'denied' : 'failure';
  }
  return 'success';
};

export const reasonForStatus = (status: number, aborted: boolean): string | undefined => {
  if (aborted) {
    return 'client_aborted';
  }
  if (status < 400) {
    return;
  }

  const reasons: Record<number, string> = {
    400: 'bad_request',
    401: 'unauthorized',
    403: 'forbidden',
    404: 'not_found',
    409: 'conflict',
    429: 'too_many_requests',
  };
  return reasons[status] ?? (status >= 500 ? 'server_error' : `http_${status}`);
};
