import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { asMutation } from '#lib/queries/client.ts';
import { updateMyPreferences } from '@immich/sdk';

export const updateMyPreferencesMutation = () =>
  asMutation(updateMyPreferences, {
    onSuccess: (preferences) => authManager.setPreferences(preferences),
    meta: { success: { toast: 'saved_settings' }, error: { toast: 'errors.unable_to_update_settings' } },
  });
