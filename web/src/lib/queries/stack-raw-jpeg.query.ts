import { asMutation } from '#lib/queries/client.ts';
import { stackRawJpegPairs } from '@immich/sdk';

export const stackRawJpegPairsMutation = () =>
  asMutation(stackRawJpegPairs, {
    meta: { success: { toast: 'stack_raw_jpeg_queued' }, error: { toast: 'errors.failed_to_stack_raw_jpeg' } },
  });
