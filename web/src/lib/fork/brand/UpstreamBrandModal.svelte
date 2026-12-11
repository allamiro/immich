<script lang="ts">
  import { useUpstreamBrand } from '#lib/fork/brand/upstream-brand.ts';
  import { Modal } from '@immich/ui';
  import type { ComponentProps } from 'svelte';

  const props: ComponentProps<typeof Modal> = $props();

  useUpstreamBrand();
</script>

<Modal {...props} />
