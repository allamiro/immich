import ServerStatus from '#lib/components/shared-components/side-bar/ServerStatus.svelte';
import { forkReleasesPageUrl } from '#lib/fork/version/fork-release.ts';
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { releaseManager } from '#lib/managers/release-manager.svelte.ts';
import { websocketStore } from '#lib/stores/websocket.ts';
import { test } from '#test/unit/fixtures.ts';
import { ReleaseType } from '@immich/sdk';
import { afterEach, expect } from 'vitest';
import { page } from 'vitest/browser';

const releaseCandidate = { major: 3, minor: 5, patch: 0, prerelease: 1, featureLevel: 1 };

afterEach(() => {
  releaseManager.value = undefined;
  websocketStore.connected.set(false);
  websocketStore.serverVersion.set(undefined as never);
});

test('offers a release the server found newer even when both versions read the same', async ({ render, settle }) => {
  await authManager.load();
  websocketStore.connected.set(true);
  websocketStore.serverVersion.set(releaseCandidate);
  releaseManager.value = {
    isAvailable: true,
    checkedAt: '2026-12-16T00:00:00.000Z',
    serverVersion: releaseCandidate,
    releaseVersion: releaseCandidate,
    type: ReleaseType.Prerelease,
  };

  await render(ServerStatus, () => Promise.resolve({}));
  await settle();

  await expect.element(page.getByRole('link')).toHaveAttribute('href', forkReleasesPageUrl);
});
