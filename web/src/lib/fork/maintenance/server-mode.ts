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
