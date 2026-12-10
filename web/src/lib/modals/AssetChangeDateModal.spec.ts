import AssetChangeDateModal from '#lib/modals/AssetChangeDateModal.svelte';
import { fromISODateTime, toTimelineAsset } from '#lib/utils/timeline-util.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { DateTime } from 'luxon';
import { describe, expect, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';

const timeZone = 'America/Indiana/Vincennes';
const storedDateTimeOriginal = '1990-03-15T20:58:00+00:00';
const storedWithOffset = '1990-03-15T15:58:00.000-05:00';

describe('AssetChangeDateModal', () => {
  test.for([timeZone, 'UTC-5'])(
    'confirming without changes keeps the time for the stored time zone %s',
    async (storedTimeZone, { data, settle, api }) => {
      const asset = factory.asset({ exifInfo: { dateTimeOriginal: storedDateTimeOriginal, timeZone: storedTimeZone } });
      data.addAssets(asset);
      const onClose = vi.fn();

      await render(AssetChangeDateModal, {
        asset: toTimelineAsset(asset),
        initialDate: fromISODateTime(storedDateTimeOriginal, storedTimeZone),
        initialTimeZone: storedTimeZone,
        onClose,
      });
      await page.getByRole('button', { name: 'confirm', exact: true }).click();
      await settle();

      expect(api.updateAsset).toHaveBeenCalledWith({
        params: { id: asset.id },
        body: { dateTimeOriginal: storedWithOffset },
      });
      const [{ body }] = api.updateAsset.calls;
      expect(DateTime.fromISO(body.dateTimeOriginal!).toMillis()).toBe(
        DateTime.fromISO(storedDateTimeOriginal).toMillis(),
      );
      expect(onClose).toHaveBeenCalledWith(true);
    },
  );
});
