import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { Reflector } from '@nestjs/core';
import { controllers } from 'src/controllers/index.js';
import { REDACTED, redactDetails } from 'src/fork/audit/audit-event.js';
import { auditRouteKeys, auditRoutes, outcomeForStatus, reasonForStatus } from 'src/fork/audit/audit-routes.js';
import { auditActions } from 'src/fork/audit/audit.types.js';

const reflector = new Reflector();

const controllerRoutes = new Set(
  controllers.flatMap((controller) => {
    const prefix = reflector.get<string>(PATH_METADATA, controller);
    return Object.values(Object.getOwnPropertyDescriptors(controller.prototype))
      .map(({ value }) => value as unknown)
      .filter(
        (handler): handler is (...args: unknown[]) => unknown =>
          typeof handler === 'function' && reflector.get(METHOD_METADATA, handler) !== undefined,
      )
      .map((handler) => {
        const method = RequestMethod[reflector.get<RequestMethod>(METHOD_METADATA, handler)];
        const path = `/${prefix}/${reflector.get<string>(PATH_METADATA, handler)}`.replaceAll(/\/+/g, '/');
        return `${method} ${path.length > 1 ? path.replace(/\/$/, '') : path}`;
      });
  }),
);

describe('audit route map', () => {
  it.each(auditRouteKeys)('%s is a real route', (key) => {
    expect(controllerRoutes.has(key)).toBe(true);
  });

  it('covers Move to album', () => {
    expect(auditRouteKeys).toContain('PUT /albums/:id/assets/move');
  });

  it.each(auditRouteKeys)('%s emits no detail that redaction would hide', (key) => {
    const result = auditRoutes[key]({
      method: 'POST',
      route: '/',
      status: 200,
      aborted: false,
      params: { id: 'id-1', userId: 'user-2' },
      body: {
        email: 'e@example.com',
        password: 'p',
        pinCode: '123456',
        isAdmin: true,
        shouldChangePassword: true,
        force: true,
        ids: ['a'],
        assetIds: ['a'],
        albumUsers: [{ userId: 'u', role: 'editor' }],
        role: 'viewer',
        targetAlbumId: 't',
        name: 'n',
        type: 'ALBUM',
      },
      response: { id: 'r', userId: 'u', userEmail: 'e', apiKey: { id: 'k' }, count: 1 },
      auth: { user: { id: 'u' }, session: { id: 's' }, sharedLink: { id: 'l' } } as never,
      state: { handled: true, previousIsAdmin: false, details: {} },
    });
    for (const event of Array.isArray(result) ? result : [result]) {
      expect(JSON.stringify(redactDetails(event.details))).not.toContain(REDACTED);
    }
  });

  it('only knows actions from the action list', () => {
    expect(new Set(auditActions).size).toBe(auditActions.length);
  });
});

describe('outcomeForStatus', () => {
  it.each([
    [200, false, 'success'],
    [204, false, 'success'],
    [302, false, 'success'],
    [400, false, 'failure'],
    [401, false, 'failure'],
    [403, false, 'denied'],
    [500, false, 'failure'],
    [200, true, 'failure'],
  ])('maps %s (aborted: %s) to %s', (status, aborted, outcome) => {
    expect(outcomeForStatus(status, aborted)).toBe(outcome);
  });
});

describe('reasonForStatus', () => {
  it.each([
    [200, false, undefined],
    [401, false, 'unauthorized'],
    [403, false, 'forbidden'],
    [418, false, 'http_418'],
    [503, false, 'server_error'],
    [200, true, 'client_aborted'],
  ])('maps %s (aborted: %s) to %s', (status, aborted, reason) => {
    expect(reasonForStatus(status, aborted)).toBe(reason);
  });
});
