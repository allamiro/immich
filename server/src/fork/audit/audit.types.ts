export const auditActions = [
  'audit.start',
  'audit.events_dropped',
  'auth.login',
  'auth.logout',
  'auth.api_key',
  'auth.session_token',
  'auth.session_unlock',
  'auth.pin_code_change',
  'auth.password_change',
  'auth.admin_sign_up',
  'auth.oauth_link',
  'auth.oauth_unlink',
  'auth.oauth_unlink_all',
  'auth.passkey_register',
  'auth.passkey_delete',
  'auth.lockout',
  'auth.unlock',
  'session.create',
  'session.lock',
  'session.revoke',
  'session.revoke_all',
  'session.expire',
  'api_key.create',
  'api_key.update',
  'api_key.rotate',
  'api_key.delete',
  'api_key.expire',
  'api_key.reject_expired',
  'user.create',
  'user.update',
  'user.trash',
  'user.delete',
  'user.restore',
  'user.admin_role_change',
  'user.password_reset',
  'system_config.update',
  'shared_link.create',
  'shared_link.update',
  'shared_link.delete',
  'shared_link.access',
  'album.user_add',
  'album.user_remove',
  'album.user_role_change',
  'album.move_assets',
  'asset.trash',
  'asset.delete',
  'asset.restore',
  'download.archive',
  'download.original',
  'library.scan',
] as const;

export type AuditAction = (typeof auditActions)[number];

export type AuditOutcome = 'success' | 'failure' | 'denied';

export type AuditTargetType =
  | 'album'
  | 'api_key'
  | 'asset'
  | 'asset_file'
  | 'library'
  | 'passkey'
  | 'session'
  | 'shared_link'
  | 'system_config'
  | 'user';

export type AuditTarget = { type: AuditTargetType; id: string };

export type AuditActor = {
  userId?: string;
  email?: string;
  apiKeyId?: string;
  sessionId?: string;
  sharedLinkId?: string;
};

export type AuditDetailValue =
  string | number | boolean | null | AuditDetailValue[] | { [key: string]: AuditDetailValue };

export type AuditDetails = Record<string, AuditDetailValue>;

export type AuditEventInput = {
  action: AuditAction;
  outcome: AuditOutcome;
  actor?: AuditActor;
  targets?: AuditTarget[];
  reason?: string;
  details?: AuditDetails;
};
