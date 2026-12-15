import { waitForServerMode } from '#lib/fork/maintenance/server-mode.ts';
import type { MockData } from '#test/common/data.ts';
import type { MockApi } from '#test/common/dispatcher.ts';
import { test } from '#test/unit/fixtures.ts';
import { beforeEach, describe, expect } from 'vitest';

const intervalMs = 5;
const serverError = { status: 502, json: { message: 'Bad gateway', statusCode: 502 } };

const answersInOrder = (data: MockData, answers: Array<boolean | 'down'>) => {
  const remaining = [...answers];
  return () => {
    const answer = remaining.length > 1 ? remaining.shift()! : remaining[0];
    return answer === 'down' ? serverError : { json: { ...data.serverConfig, maintenanceMode: answer } };
  };
};

let requestsBefore = 0;

beforeEach<{ api: MockApi }>(({ api }) => {
  requestsBefore = api.getServerConfig.calls.length;
});

const requests = (api: MockApi) => api.getServerConfig.calls.length - requestsBefore;

describe('waitForServerMode', () => {
  test('keeps asking until the server reports the mode', async ({ api, data }) => {
    api.on({ getServerConfig: answersInOrder(data, [false, false, true]) });

    await expect(waitForServerMode(true, { intervalMs })).resolves.toBe(true);

    expect(requests(api)).toBe(3);
  });

  test('keeps asking while the server does not answer', async ({ api, data }) => {
    api.on({ getServerConfig: answersInOrder(data, ['down', 'down', true]) });

    await expect(waitForServerMode(true, { intervalMs })).resolves.toBe(true);

    expect(requests(api)).toBe(3);
  });

  test('waits for the server to leave maintenance mode', async ({ api, data }) => {
    api.on({ getServerConfig: answersInOrder(data, [true, false]) });

    await expect(waitForServerMode(false, { intervalMs })).resolves.toBe(true);

    expect(requests(api)).toBe(2);
  });

  test('gives up once the mode is no longer awaited', async ({ api, data }) => {
    api.on({ getServerConfig: answersInOrder(data, [false]) });
    let attempts = 0;

    await expect(waitForServerMode(true, { intervalMs, isStillAwaited: () => ++attempts <= 2 })).resolves.toBe(false);

    expect(requests(api)).toBe(2);
  });
});
