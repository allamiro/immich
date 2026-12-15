import { reloadOnceServerIsInMode, waitForServerMode } from '#lib/fork/maintenance/server-mode.ts';
import type { MockData } from '#test/common/data.ts';
import type { MockApi } from '#test/common/dispatcher.ts';
import { test } from '#test/unit/fixtures.ts';
import { beforeEach, describe, expect, vi } from 'vitest';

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

describe('reloadOnceServerIsInMode', () => {
  test('reloads the page once the server is in maintenance mode', async ({ api, data }) => {
    api.on({ getServerConfig: answersInOrder(data, [false, 'down', true]) });
    const reload = vi.fn();

    await reloadOnceServerIsInMode(true, { intervalMs, reload });

    expect(reload).toHaveBeenCalledTimes(1);
    expect(requests(api)).toBe(3);
  });

  test('asks once when the same mode is awaited twice', async ({ api, data }) => {
    api.on({ getServerConfig: answersInOrder(data, [false, false, true]) });
    const reload = vi.fn();

    await Promise.all([
      reloadOnceServerIsInMode(true, { intervalMs, reload }),
      reloadOnceServerIsInMode(true, { intervalMs, reload }),
    ]);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(requests(api)).toBe(3);
  });

  test('awaits the same mode again after a finished wait', async ({ api, data }) => {
    api.on({ getServerConfig: answersInOrder(data, [true]) });
    const reload = vi.fn();

    await reloadOnceServerIsInMode(true, { intervalMs, reload });
    await reloadOnceServerIsInMode(true, { intervalMs, reload });

    expect(reload).toHaveBeenCalledTimes(2);
    expect(requests(api)).toBe(2);
  });

  test('leaves a page alone that already matches the mode', async ({ api }) => {
    const reload = vi.fn();

    await reloadOnceServerIsInMode(false, { intervalMs, reload });

    expect(reload).not.toHaveBeenCalled();
    expect(requests(api)).toBe(0);
  });
});
