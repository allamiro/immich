import { CallHandler, ExecutionContext, Injectable, NestInterceptor, NestMiddleware } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { NextFunction, Request, Response } from 'express';
import { Observable, from, mergeMap, tap } from 'rxjs';
import { AuthDto } from 'src/dtos/auth.dto.js';
import { ImmichCookie, ImmichHeader, ImmichQuery } from 'src/enum.js';
import { contextFromRequest } from 'src/fork/audit/audit-context.js';
import { getAuditRequestState } from 'src/fork/audit/audit-request-state.js';
import {
  RouteAuditContext,
  RouteAuditEvent,
  auditRoutes,
  outcomeForStatus,
  reasonForStatus,
  str,
} from 'src/fork/audit/audit-routes.js';
import { ForkAuditService } from 'src/fork/audit/audit.service.js';
import { AuditAction, AuditEventInput } from 'src/fork/audit/audit.types.js';
import { UserRepository } from 'src/repositories/user.repository.js';

type Credential = 'shared_link' | 'session' | 'api_key';

const credentialActions: Record<Credential, AuditAction> = {
  shared_link: 'shared_link.access',
  session: 'auth.session_token',
  api_key: 'auth.api_key',
};

const routePrefix = '/api';

export const normalizeRoute = (path: unknown) => {
  if (typeof path !== 'string') {
    return;
  }
  const route = path.startsWith(`${routePrefix}/`) ? path.slice(routePrefix.length) : path;
  return route.length > 1 && route.endsWith('/') ? route.slice(0, -1) : route;
};

export const getCredential = (req: Request): Credential | undefined => {
  const { headers } = req;
  const query = (req.query ?? {}) as Record<string, unknown>;
  const cookies = (req.cookies ?? {}) as Record<string, unknown>;
  if (
    headers[ImmichHeader.SharedLinkKey] ||
    headers[ImmichHeader.SharedLinkSlug] ||
    query[ImmichQuery.SharedLinkKey] ||
    query[ImmichQuery.SharedLinkSlug]
  ) {
    return 'shared_link';
  }

  if (
    headers[ImmichHeader.UserToken] ||
    headers[ImmichHeader.SessionToken] ||
    query[ImmichQuery.SessionKey] ||
    headers.authorization?.toLowerCase().startsWith('bearer ') ||
    cookies[ImmichCookie.AccessToken]
  ) {
    return 'session';
  }

  if (headers[ImmichHeader.ApiKey] || query[ImmichQuery.ApiKey]) {
    return 'api_key';
  }
};

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const requestDetails = (ctx: RouteAuditContext, credential: Credential | undefined) => ({
  method: ctx.method,
  route: ctx.route,
  status: ctx.status,
  ...(!(ctx.state.handled || !credential) && { credential }),
});

const finalize = (
  event: RouteAuditEvent,
  ctx: RouteAuditContext,
  credential: Credential | undefined,
): AuditEventInput => ({
  ...event,
  outcome: event.outcome ?? outcomeForStatus(ctx.status, ctx.aborted),
  reason: event.reason === null ? undefined : (event.reason ?? reasonForStatus(ctx.status, ctx.aborted)),
  details: { ...event.details, request: requestDetails(ctx, credential) },
});

export const buildHttpAuditEvents = (
  ctx: RouteAuditContext,
  credential: Credential | undefined,
  shouldRecordApiKeyUse: (apiKeyId: string) => boolean,
): AuditEventInput[] => {
  const rule = auditRoutes[`${ctx.method} ${ctx.route}`];
  const events: RouteAuditEvent[] = [];
  const rejectedBeforeHandler = !ctx.state.handled;

  if (rejectedBeforeHandler && ctx.status === 401) {
    if (credential) {
      events.push({ action: credentialActions[credential] });
    }
  } else if (rule) {
    const result = rule(ctx);
    events.push(...(Array.isArray(result) ? result : [result]));
  } else if (rejectedBeforeHandler && ctx.status === 403 && credential) {
    events.push({ action: credentialActions[credential] });
  }

  const apiKeyId = ctx.auth?.apiKey?.id;
  if (apiKeyId && shouldRecordApiKeyUse(apiKeyId)) {
    events.push({ action: 'auth.api_key', outcome: 'success', reason: null });
  }

  return events.map((event) => finalize(event, ctx, credential));
};

@Injectable()
export class ForkAuditMiddleware implements NestMiddleware {
  constructor(private audit: ForkAuditService) {}

  use(req: Request, res: Response, next: NextFunction) {
    if (this.audit.enabled) {
      res.once('close', () => this.onClose(req, res));
    }
    next();
  }

  private onClose(req: Request, res: Response) {
    try {
      const route = normalizeRoute((req.route as { path?: unknown } | undefined)?.path);
      if (!route) {
        return;
      }

      const ctx: RouteAuditContext = {
        method: req.method,
        route,
        status: res.statusCode,
        aborted: !res.writableFinished,
        params: asRecord(req.params),
        body: asRecord(req.body),
        response: undefined,
        auth: (req as Request & { user?: AuthDto }).user,
        state: getAuditRequestState(req),
      };
      ctx.response = ctx.state.response;

      const context = contextFromRequest(req, res);
      const events = buildHttpAuditEvents(ctx, getCredential(req), (apiKeyId) =>
        this.audit.shouldRecordApiKeyUse(apiKeyId),
      );
      for (const event of events) {
        this.audit.recordWithContext(event, context);
      }
    } catch (error) {
      this.audit.reportError('http', error);
    }
  }
}

@Injectable()
export class ForkAuditInterceptor implements NestInterceptor {
  constructor(
    private audit: ForkAuditService,
    private moduleRef: ModuleRef,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (!this.audit.enabled || context.getType() !== 'http') {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest<Request>();
    const state = getAuditRequestState(req);
    state.handled = true;

    const handle = () =>
      next.handle().pipe(
        tap((value) => {
          state.response = value;
        }),
      );

    const lookup = this.lookupPreviousIsAdmin(req);
    return lookup ? from(lookup).pipe(mergeMap(() => handle())) : handle();
  }

  private lookupPreviousIsAdmin(req: Request) {
    const route = normalizeRoute((req.route as { path?: unknown } | undefined)?.path);
    const body = asRecord(req.body);
    const id = str(asRecord(req.params).id);
    if (
      route !== '/admin/users/:id' ||
      !['PUT', 'PATCH'].includes(req.method) ||
      typeof body.isAdmin !== 'boolean' ||
      !id
    ) {
      return;
    }

    return (async () => {
      try {
        const user = await this.moduleRef.get(UserRepository, { strict: false }).get(id, { withDeleted: true });
        getAuditRequestState(req).previousIsAdmin = user?.isAdmin;
      } catch (error) {
        this.audit.reportError('lookup', error);
      }
    })();
  }
}
