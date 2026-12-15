import { restartNoticeManager } from '#lib/managers/restart-notice-manager.svelte.ts';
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

describe('restartNoticeManager.reloadOnceServerIsInMode', () => {
  test('reloads the page once the server is in maintenance mode', async ({ api, data }) => {
    api.on({ getServerConfig: answersInOrder(data, [false, 'down', true]) });
    const reload = vi.fn();

    await restartNoticeManager.reloadOnceServerIsInMode(true, { intervalMs, reload });

    expect(reload).toHaveBeenCalledTimes(1);
    expect(requests(api)).toBe(3);
  });

  test('asks once when the same mode is awaited twice', async ({ api, data }) => {
    api.on({ getServerConfig: answersInOrder(data, [false, false, true]) });
    const reload = vi.fn();

    await Promise.all([
      restartNoticeManager.reloadOnceServerIsInMode(true, { intervalMs, reload }),
      restartNoticeManager.reloadOnceServerIsInMode(true, { intervalMs, reload }),
    ]);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(requests(api)).toBe(3);
  });

  test('awaits the same mode again after a finished wait', async ({ api, data }) => {
    api.on({ getServerConfig: answersInOrder(data, [true]) });
    const reload = vi.fn();

    await restartNoticeManager.reloadOnceServerIsInMode(true, { intervalMs, reload });
    await restartNoticeManager.reloadOnceServerIsInMode(true, { intervalMs, reload });

    expect(reload).toHaveBeenCalledTimes(2);
    expect(requests(api)).toBe(2);
  });

  test('leaves a page alone that already matches the mode', async ({ api }) => {
    const reload = vi.fn();

    await restartNoticeManager.reloadOnceServerIsInMode(false, { intervalMs, reload });

    expect(reload).not.toHaveBeenCalled();
    expect(requests(api)).toBe(0);
  });
});
