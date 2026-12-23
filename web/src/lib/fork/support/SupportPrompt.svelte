<script lang="ts">
  import Portal from '#lib/elements/Portal.svelte';
  import { productName } from '#lib/fork/brand/brand.ts';
  import { supportUrl } from '#lib/fork/support/support.ts';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { updateMyPreferences } from '@immich/sdk';
  import { Button, Icon, IconButton, Logo } from '@immich/ui';
  import { mdiClose, mdiOpenInNew } from '@mdi/js';
  import { t } from 'svelte-i18n';
  import { SvelteDate } from 'svelte/reactivity';
  import { fade } from 'svelte/transition';

  const neverShowAgainYear = 2124;

  let showPanel = $state(false);
  let hoverPanel = $state(false);
  let hoverLink = $state(false);
  let link = $state<HTMLAnchorElement>();
  let panel = $state<HTMLDialogElement>();

  const onLinkHover = () => {
    showPanel = true;
    hoverLink = true;
  };

  const dismissPanel = () => {
    link?.focus();
    showPanel = false;
    hoverPanel = false;
  };

  const getPanelControls = () =>
    panel?.getClientRects().length ? [...panel.querySelectorAll<HTMLElement>('a, button')] : [];

  const onLinkKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && showPanel) {
      event.stopPropagation();
      dismissPanel();
      return;
    }

    const firstControl = getPanelControls().at(0);
    if (event.key === 'Tab' && !event.shiftKey && firstControl) {
      event.preventDefault();
      firstControl.focus();
    }
  };

  const onPanelKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      dismissPanel();
      return;
    }

    const edgeControl = getPanelControls().at(event.shiftKey ? 0 : -1);
    if (event.key !== 'Tab' || document.activeElement !== edgeControl) {
      return;
    }

    link?.focus();
    if (event.shiftKey) {
      event.preventDefault();
    }
  };

  const hidePrompt = async (always: boolean) => {
    const hideBuyButtonUntil = new SvelteDate();

    if (always) {
      hideBuyButtonUntil.setFullYear(neverShowAgainYear);
    } else {
      hideBuyButtonUntil.setDate(hideBuyButtonUntil.getDate() + 30);
    }

    try {
      const preferences = await updateMyPreferences({
        userPreferencesUpdateDto: { purchase: { hideBuyButtonUntil: hideBuyButtonUntil.toISOString() } },
      });
      authManager.setPreferences(preferences);
      showPanel = false;
    } catch (error) {
      handleError(error, $t('errors.error_hiding_buy_button'));
    }
  };

  $effect(() => {
    if (showPanel && !hoverPanel && !hoverLink) {
      setTimeout(() => {
        if (!hoverPanel && !hoverLink) {
          showPanel = false;
        }
      }, 300);
    }
  });
</script>

<a
  bind:this={link}
  href={supportUrl}
  target="_blank"
  rel="noopener noreferrer"
  onmouseover={onLinkHover}
  onmouseleave={() => (hoverLink = false)}
  onfocus={onLinkHover}
  onblur={() => (hoverLink = false)}
  onkeydown={onLinkKeydown}
  class="mt-2 flex w-full min-w-52 place-content-center place-items-center justify-between rounded-lg border border-immich-primary/20 p-2 shadow-md dark:border-immich-dark-primary/10 dark:bg-immich-dark-primary/10"
>
  <div class="flex place-content-center place-items-center gap-1">
    <Logo variant="icon" size="tiny" />
    <p class="flex font-medium text-primary">
      {$t('support_fork_button', { values: { product: productName } })}
    </p>
  </div>

  <Icon icon={mdiOpenInNew} class="hidden font-medium text-primary sidebar:flex" size="18" />
</a>

<Portal target="body">
  {#if showPanel}
    <dialog
      bind:this={panel}
      open
      aria-labelledby="support-prompt-title"
      class="absolute inset-s-64 bottom-19 hidden w-125 rounded-3xl border border-gray-200 bg-gray-50 px-8 py-6 text-black shadow-2xl sidebar:block dark:border-gray-800 dark:bg-immich-dark-gray dark:text-white"
      transition:fade={{ duration: 150 }}
      onmouseenter={() => (hoverPanel = true)}
      onmouseleave={() => (hoverPanel = false)}
      onfocusin={() => (hoverPanel = true)}
      onfocusout={() => (hoverPanel = false)}
      onkeydown={onPanelKeydown}
    >
      <div class="flex place-items-center justify-between">
        <Logo variant="icon" size="small" />
        <IconButton
          shape="round"
          color="secondary"
          variant="ghost"
          icon={mdiClose}
          onclick={dismissPanel}
          aria-label={$t('close')}
          size="medium"
          class="text-immich-dark-gray/85 dark:text-immich-gray"
        />
      </div>

      <h1 id="support-prompt-title" class="my-3 text-lg font-medium text-primary">
        {$t('support_fork_button', { values: { product: productName } })}
      </h1>

      <div class="my-4 flex flex-col gap-4 text-gray-800 dark:text-white">
        <p>{$t('support_fork_panel_info_1', { values: { product: productName } })}</p>
        <p>{$t('support_fork_panel_info_2')}</p>
      </div>

      <Button
        shape="round"
        class="mt-2"
        fullWidth
        href={supportUrl}
        target="_blank"
        rel="noopener noreferrer"
        trailingIcon={mdiOpenInNew}
      >
        {$t('support_fork_donate')}
      </Button>
      <div class="mt-3 flex gap-4">
        <Button shape="round" size="small" fullWidth color="secondary" variant="ghost" onclick={() => hidePrompt(true)}>
          {$t('purchase_button_never_show_again')}
        </Button>
        <Button
          shape="round"
          size="small"
          fullWidth
          color="secondary"
          variant="ghost"
          onclick={() => hidePrompt(false)}
        >
          {$t('purchase_button_reminder')}
        </Button>
      </div>
    </dialog>
  {/if}
</Portal>

<style>
  dialog {
    margin: 0;
  }
</style>
