<script lang="ts">
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { queryClient } from '#lib/queries/client.ts';
  import { stackRawJpegPairsMutation } from '#lib/queries/stack-raw-jpeg.query.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { updateMyPreferences } from '@immich/sdk';
  import { Button, Field, Switch, Text, toastManager } from '@immich/ui';
  import { createMutation } from '@tanstack/svelte-query';
  import { t } from 'svelte-i18n';
  import { fade } from 'svelte/transition';

  let autoStackRawJpeg = $state(authManager.preferences.stacks?.autoStackRawJpeg ?? false);

  const stackExistingPairs = createMutation(
    () => stackRawJpegPairsMutation(),
    () => queryClient,
  );

  const handleSave = async () => {
    try {
      const response = await updateMyPreferences({ userPreferencesUpdateDto: { stacks: { autoStackRawJpeg } } });
      authManager.setPreferences(response);
      toastManager.primary($t('saved_settings'));
    } catch (error) {
      handleError(error, $t('errors.unable_to_update_settings'));
    }
  };

  const onsubmit = (event: Event) => {
    event.preventDefault();
  };
</script>

<section class="my-4">
  <div in:fade={{ duration: 500 }}>
    <form autocomplete="off" {onsubmit}>
      <div class="flex flex-col gap-4 sm:ms-8">
        <Field label={$t('stack_raw_jpeg_automatically')} description={$t('stack_raw_jpeg_automatically_description')}>
          <Switch bind:checked={autoStackRawJpeg} />
        </Field>
        <div class="flex justify-end">
          <Button shape="round" type="submit" size="small" onclick={() => handleSave()}>{$t('save')}</Button>
        </div>
        <div class="flex w-full flex-col items-start gap-3 sm:flex-row sm:items-center">
          <div class="min-w-0 flex-1 text-start">
            <Text size="small" fontWeight="medium">{$t('stack_raw_jpeg_library')}</Text>
            <Text id="stack-raw-jpeg-library-description" color="muted" size="small">
              {$t('stack_raw_jpeg_library_description')}
            </Text>
          </div>
          <Button
            shape="round"
            type="button"
            size="small"
            variant="outline"
            aria-describedby="stack-raw-jpeg-library-description"
            loading={stackExistingPairs.isPending}
            disabled={stackExistingPairs.isPending}
            onclick={() => stackExistingPairs.mutate([])}
          >
            {$t('stack_raw_jpeg_existing')}
          </Button>
        </div>
      </div>
    </form>
  </div>
</section>
