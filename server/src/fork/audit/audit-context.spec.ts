import express, { Request, Response } from 'express';
import { CLS_ID, CLS_REQ, ClsServiceManager } from 'nestjs-cls';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { contextFromCls, contextFromRequest, normalizeIp } from 'src/fork/audit/audit-context.js';
import { AuditContext } from 'src/fork/audit/audit-event.js';
import { ConfigRepository } from 'src/repositories/config.repository.js';

const upstreamTrustProxy = () => ['loopback', ...new ConfigRepository().getEnv().network.trustedProxies];

const requestFrom = (remoteAddress: string, headers: Record<string, string>) =>
  new Promise<AuditContext>((resolve, reject) => {
    const app = express();
    app.set('trust proxy', upstreamTrustProxy());
    app.get('/probe', (req, res) => {
      resolve(contextFromRequest(req, res));
      res.end();
    });

    const socket = new Socket();
    Object.defineProperty(socket, 'remoteAddress', { value: remoteAddress });
    const req = new IncomingMessage(socket);
    req.method = 'GET';
    req.url = '/probe';
    req.headers = headers;
    const res = new ServerResponse(req);
    app(req as Request, res as unknown as Response, reject);
  });

describe('contextFromRequest', () => {
  it('ignores a spoofed X-Forwarded-For from an untrusted peer', async () => {
    const context = await requestFrom('203.0.113.7', { 'x-forwarded-for': '198.51.100.99' });
    expect(context.sourceIp).toBe('203.0.113.7');
  });

  it('uses X-Forwarded-For from a proxy that upstream trusts by default', async () => {
    const context = await requestFrom('10.0.0.2', { 'x-forwarded-for': '198.51.100.99' });
    expect(context.sourceIp).toBe('198.51.100.99');
  });

  it('reads the user agent and the actor', () => {
    const req = {
      ip: '203.0.113.7',
      headers: { 'user-agent': 'Immich/2.0' },
      user: {
        user: { id: 'user-1', email: 'a@example.com' },
        apiKey: { id: 'key-1' },
      },
    } as unknown as Request;

    expect(contextFromRequest(req)).toEqual({
      actor: {
        userId: 'user-1',
        email: 'a@example.com',
        apiKeyId: 'key-1',
        sessionId: undefined,
        sharedLinkId: undefined,
      },
      sourceIp: '203.0.113.7',
      userAgent: 'Immich/2.0',
      requestId: null,
    });
  });
});

describe('normalizeIp', () => {
  it.each([
    ['::ffff:10.250.130.1', '10.250.130.1'],
    ['203.0.113.7', '203.0.113.7'],
    ['2001:db8::1', '2001:db8::1'],
    ['::ffff:abcd', '::ffff:abcd'],
    [undefined, null],
  ])('normalizes %s to %s', (ip, expected) => {
    expect(normalizeIp(ip)).toBe(expected);
  });
});

describe('contextFromCls', () => {
  it('is empty outside a request', () => {
    expect(contextFromCls()).toEqual({ actor: {}, sourceIp: null, userAgent: null, requestId: null });
  });

  it('reads the request and the correlation id that upstream stores in the CLS', async () => {
    const cls = ClsServiceManager.getClsService();
    const req = { ip: '203.0.113.9', headers: {}, user: { user: { id: 'user-2', email: 'b@example.com' } } };

    const context = await cls.run(async () => {
      cls.set(CLS_ID, 'correlation-1');
      cls.set(CLS_REQ, req);
      await Promise.resolve();
      return contextFromCls();
    });

    expect(context).toMatchObject({
      actor: { userId: 'user-2', email: 'b@example.com' },
      sourceIp: '203.0.113.9',
      requestId: 'correlation-1',
    });
  });
});
