import { waitForServerMode } from '#lib/fork/maintenance/server-mode.ts';
import { maintenanceShouldRedirect } from '#lib/utils/maintenance.ts';

type ReloadOptions = {
  intervalMs?: number;
  reload?: () => void;
};

class RestartNoticeManager {
  #awaitedMode: boolean | undefined;

  async reloadOnceServerIsInMode(
    isMaintenanceMode: boolean,
    { intervalMs, reload = () => location.reload() }: ReloadOptions = {},
  ) {
    if (this.#awaitedMode === isMaintenanceMode) {
      return;
    }
    this.#awaitedMode = isMaintenanceMode;

    const isStillAwaited = () =>
      this.#awaitedMode === isMaintenanceMode && maintenanceShouldRedirect(isMaintenanceMode, location);
    const hasReachedMode = await waitForServerMode(isMaintenanceMode, { intervalMs, isStillAwaited });

    if (this.#awaitedMode === isMaintenanceMode) {
      this.#awaitedMode = undefined;
    }
    if (hasReachedMode) {
      reload();
    }
  }
}

export const restartNoticeManager = new RestartNoticeManager();
