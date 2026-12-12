<script lang="ts">
  import type { Size } from '@immich/ui';
  import upstreamMark from '/node_modules/@immich/ui/dist/assets/immich-logo.svg';

  type Props = {
    size?: Size;
  };

  const { size = 'medium' }: Props = $props();

  const heights: Record<Size, string> = {
    tiny: 'h-8',
    small: 'h-10',
    medium: 'h-12',
    large: 'h-16',
    giant: 'h-24',
  };
</script>

<img src={upstreamMark} class="aspect-square {heights[size]}" alt="Immich logo" draggable="false" />
