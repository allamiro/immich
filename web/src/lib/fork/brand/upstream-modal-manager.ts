import UpstreamBrandModalRoot from '#lib/fork/brand/UpstreamBrandModalRoot.svelte';
import { modalManager } from '@immich/ui';
import type { Component } from 'svelte';

const upstreamBrandModalManager: typeof modalManager = Object.create(modalManager);

upstreamBrandModalManager.open = ((component: Component<Record<string, unknown>>, props?: Record<string, unknown>) =>
  modalManager.open(UpstreamBrandModalRoot, { component, props: props ?? {} })) as typeof modalManager.open;

export { upstreamBrandModalManager };
