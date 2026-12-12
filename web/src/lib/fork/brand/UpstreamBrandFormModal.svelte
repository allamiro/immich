<script lang="ts">
  import { useUpstreamBrand } from '#lib/fork/brand/upstream-brand.ts';
  import { FormModal } from '@immich/ui';
  import type { ComponentProps } from 'svelte';

  const props: ComponentProps<typeof FormModal> = $props();

  useUpstreamBrand();
</script>

<FormModal {...props} />
