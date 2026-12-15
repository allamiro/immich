<script lang="ts">
  import { OpenQueryParam } from '#lib/constants.ts';
  import SupportPrompt from '#lib/fork/support/SupportPrompt.svelte';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { Route } from '#lib/route.ts';
  import { getAccountAge } from '#lib/utils/auth.ts';
  import { getButtonVisibility } from '#lib/utils/purchase-utils.ts';
  import { SupporterBadge } from '@immich/ui';
  import { goto } from '$app/navigation';

  const showSupportPrompt = $derived(getButtonVisibility());
</script>

<div class="license-status ps-4 text-sm">
  {#if authManager.isPurchased && authManager.preferences.purchase.showSupportBadge}
    <button
      onclick={() => goto(Route.userSettings({ isOpen: OpenQueryParam.PURCHASE_SETTINGS }))}
      class="mt-2 w-full"
      type="button"
    >
      <SupporterBadge size="small" effect="always" />
    </button>
  {:else if !authManager.isPurchased && showSupportPrompt && getAccountAge() > 14}
    <SupportPrompt />
  {/if}
</div>
