<script lang="ts">
  import { useUpstreamBrand } from '#lib/fork/brand/upstream-brand.ts';
  import type { Component } from 'svelte';

  type Props = {
    component: Component<Record<string, unknown>>;
    props: Record<string, unknown>;
    onClose: (...args: unknown[]) => void;
  };

  const { component: Modal, props, onClose }: Props = $props();

  useUpstreamBrand();
</script>

<Modal {...props} {onClose} />
