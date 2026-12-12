<script lang="ts">
  import { Button, HStack, Modal, ModalBody, ModalFooter } from '@immich/ui';
  import { t } from 'svelte-i18n';

  type Props = {
    sourceName: string;
    targetName: string;
    assetCount: number;
    onClose: (confirmed?: boolean) => void;
  };

  const { sourceName, targetName, assetCount, onClose }: Props = $props();

  let cancelButton = $state<HTMLElement | null>(null);

  const values = $derived({ count: assetCount, source: sourceName, target: targetName, album: targetName });

  const keepFocusForCancel = (event: Event) => event.preventDefault();

  $effect(() => {
    cancelButton?.focus();
  });
</script>

<Modal
  title={$t('album_merge_confirm_title', { values })}
  onClose={() => onClose(false)}
  size="small"
  icon={false}
  onOpenAutoFocus={keepFocusForCancel}
>
  <ModalBody>
    <div class="flex flex-col gap-2">
      <p>{$t('album_merge_confirm_move', { values })}</p>
      <p>{$t('album_merge_confirm_delete', { values })}</p>
    </div>
  </ModalBody>

  <ModalFooter>
    <HStack fullWidth>
      <Button bind:ref={cancelButton} shape="round" color="secondary" fullWidth onclick={() => onClose(false)}>
        {$t('cancel')}
      </Button>
      <Button shape="round" color="danger" fullWidth onclick={() => onClose(true)}>
        {$t('merge')}
      </Button>
    </HStack>
  </ModalFooter>
</Modal>
