import { Request, Response } from 'express';
import { CLS_REQ, ClsServiceManager } from 'nestjs-cls';
import { AuthDto } from 'src/dtos/auth.dto.js';
import { ImmichHeader } from 'src/enum.js';
import { AuditContext, emptyContext } from 'src/fork/audit/audit-event.js';
import { AuditActor } from 'src/fork/audit/audit.types.js';

export const actorFromAuth = (auth: AuthDto | undefined): AuditActor => {
  if (!auth?.user) {
    return {};
  }

  return {
    userId: auth.user.id,
    email: auth.user.email,
    apiKeyId: auth.apiKey?.id,
    sessionId: auth.session?.id,
    sharedLinkId: auth.sharedLink?.id,
  };
};

const firstHeader = (value: string | string[] | number | undefined) => {
  const first = Array.isArray(value) ? value[0] : value;
  return first === undefined ? null : String(first);
};

export const normalizeIp = (ip: string | undefined) => {
  if (!ip) {
    return null;
  }
  return /^::ffff:\d{1,3}(\.\d{1,3}){3}$/i.test(ip) ? ip.slice(7) : ip;
};

export const contextFromRequest = (req: Request, res?: Response): AuditContext => ({
  actor: actorFromAuth((req as Request & { user?: AuthDto }).user),
  sourceIp: normalizeIp(req.ip),
  userAgent: firstHeader(req.headers['user-agent']),
  requestId: firstHeader(res?.getHeader(ImmichHeader.CorrelationId)),
});

export const contextFromCls = (): AuditContext => {
  const cls = ClsServiceManager.getClsService();
  if (!cls.isActive()) {
    return emptyContext();
  }

  const req = cls.get<Request | undefined>(CLS_REQ);
  const context = req ? contextFromRequest(req) : emptyContext();
  const requestId = cls.getId();
  return { ...context, requestId: typeof requestId === 'string' ? requestId : context.requestId };
};
