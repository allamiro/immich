<script lang="ts">
  import { useUpstreamBrand } from '#lib/fork/brand/upstream-brand.ts';
  import { Logo } from '@immich/ui';
  import type { ComponentProps } from 'svelte';

  const props: ComponentProps<typeof Logo> = $props();

  useUpstreamBrand();
</script>

<Logo {...props} />
