<script lang="ts">
  import { Button, HStack, Modal, ModalBody, ModalFooter } from '@immich/ui';
  import { t } from 'svelte-i18n';

  type Props = {
    albumName: string;
    duplicateCount: number;
    totalCount: number;
    onClose: (choice?: 'all' | 'skip') => void;
  };

  const { albumName, duplicateCount, totalCount, onClose }: Props = $props();

  const allDuplicates = $derived(duplicateCount === totalCount);
  const values = $derived({ count: duplicateCount, album: albumName });
</script>

<Modal
  title={$t(allDuplicates ? 'move_to_album_duplicates_all_title' : 'move_to_album_duplicates_some_title', { values })}
  onClose={() => onClose()}
  size="small"
  icon={false}
  focusOnOpen
>
  <ModalBody>
    <p>
      {$t(allDuplicates ? 'move_to_album_duplicates_all_description' : 'move_to_album_duplicates_some_description', {
        values,
      })}
    </p>
  </ModalBody>

  <ModalFooter>
    <HStack fullWidth>
      {#if allDuplicates}
        <Button shape="round" color="secondary" variant="outline" fullWidth onclick={() => onClose()}>
          {$t('move_to_album_duplicates_keep_both')}
        </Button>
        <Button shape="round" fullWidth onclick={() => onClose('all')}>
          {$t('move_to_album_duplicates_remove')}
        </Button>
      {:else}
        <Button shape="round" color="secondary" variant="ghost" fullWidth onclick={() => onClose()}>
          {$t('cancel')}
        </Button>
        <Button shape="round" color="secondary" variant="outline" fullWidth onclick={() => onClose('skip')}>
          {$t('move_to_album_duplicates_skip', { values })}
        </Button>
        <Button shape="round" fullWidth onclick={() => onClose('all')}>
          {$t('move_to_album_duplicates_move_all')}
        </Button>
      {/if}
    </HStack>
  </ModalFooter>
</Modal>
