import { maintenanceShouldRedirect } from '#lib/utils/maintenance.ts';
import { getServerConfig } from '@immich/sdk';

const defaultIntervalMs = 1000;

type WaitOptions = {
  intervalMs?: number;
  isStillAwaited?: () => boolean;
};

const pause = (durationMs: number) => new Promise((resolve) => setTimeout(resolve, durationMs));

const isServerInMode = async (isMaintenanceMode: boolean) => {
  try {
    const { maintenanceMode } = await getServerConfig();
    return maintenanceMode === isMaintenanceMode;
  } catch {
    return false;
  }
};

export const waitForServerMode = async (
  isMaintenanceMode: boolean,
  { intervalMs = defaultIntervalMs, isStillAwaited = () => true }: WaitOptions = {},
) => {
  while (isStillAwaited()) {
    if (await isServerInMode(isMaintenanceMode)) {
      return isStillAwaited();
    }
    await pause(intervalMs);
  }
  return false;
};

let awaitedMode: boolean | undefined;

export const reloadOnceServerIsInMode = async (
  isMaintenanceMode: boolean,
  { intervalMs, reload = () => location.reload() }: { intervalMs?: number; reload?: () => void } = {},
) => {
  if (awaitedMode === isMaintenanceMode) {
    return;
  }
  awaitedMode = isMaintenanceMode;

  const isStillAwaited = () =>
    awaitedMode === isMaintenanceMode && maintenanceShouldRedirect(isMaintenanceMode, location);
  const hasReachedMode = await waitForServerMode(isMaintenanceMode, { intervalMs, isStillAwaited });

  if (awaitedMode === isMaintenanceMode) {
    awaitedMode = undefined;
  }
  if (hasReachedMode) {
    reload();
  }
};
