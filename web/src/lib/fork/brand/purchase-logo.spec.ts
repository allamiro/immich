import TestWrapper from '#lib/components/TestWrapper.svelte';
import PurchaseInfo from '#lib/components/shared-components/side-bar/PurchaseInfo.svelte';
import UpstreamLogo from '#lib/fork/brand/UpstreamLogo.svelte';
import mark from '#lib/fork/brand/assets/mark.svg';
import { expect } from 'vitest';
import { render } from 'vitest-browser-svelte';
import SupporterBadge from '../../../routes/(user)/buy/SupporterBadge.svelte';
import upstreamMark from '/node_modules/@immich/ui/dist/assets/immich-logo.svg';

vi.mock('#lib/managers/auth-manager.svelte.ts', () => ({
  authManager: { isPurchased: false, preferences: { purchase: { showSupportBadge: false } } },
}));
vi.mock(import('#lib/utils/purchase-utils.ts'), async (importOriginal) => ({
  ...(await importOriginal()),
  getButtonVisibility: () => true,
}));
vi.mock(import('#lib/utils/auth.ts'), async (importOriginal) => ({
  ...(await importOriginal()),
  getAccountAge: () => 30,
}));
vi.mock('#lib/queries/client.ts', () => ({ createMutation: () => ({ mutate: vi.fn() }) }));
vi.mock('#lib/queries/user.query.ts', () => ({ updateMyPreferencesMutation: vi.fn() }));

const logos = (element: HTMLElement) =>
  [...element.querySelectorAll('img')].map((img) => ({ src: img.getAttribute('src'), alt: img.getAttribute('alt') }));

describe("Immich's purchase surfaces", () => {
  it('keeps the upstream logo apart from the fork mark', () => {
    expect(upstreamMark).not.toBe(mark);
  });

  it('renders the upstream logo', async () => {
    const { baseElement } = await render(UpstreamLogo, { size: 'tiny' });
    expect(logos(baseElement)).toEqual([{ src: upstreamMark, alt: 'Immich logo' }]);
  });

  it('shows the upstream logo on the supporter badge', async () => {
    const { baseElement } = await render(SupporterBadge, {});
    expect(logos(baseElement)).toEqual([{ src: upstreamMark, alt: 'Immich logo' }]);
  });

  it('shows the fork mark on the support prompt in the sidebar', async () => {
    const { baseElement } = await render(TestWrapper, { component: PurchaseInfo, componentProps: {} });
    expect(logos(baseElement)).toEqual([{ src: mark, alt: 'Allamiro Photos logo' }]);
  });
});
