import { getContext, setContext } from 'svelte';
import futoDark from '/node_modules/@immich/ui/dist/assets/immich-logo-futo-dark.svg';
import futoLight from '/node_modules/@immich/ui/dist/assets/immich-logo-futo-light.svg';
import inlineDark from '/node_modules/@immich/ui/dist/assets/immich-logo-inline-dark.svg';
import inlineLight from '/node_modules/@immich/ui/dist/assets/immich-logo-inline-light.svg';
import stackedDark from '/node_modules/@immich/ui/dist/assets/immich-logo-stacked-dark.svg';
import stackedLight from '/node_modules/@immich/ui/dist/assets/immich-logo-stacked-light.svg';
import icon from '/node_modules/@immich/ui/dist/assets/immich-logo.svg';

const upstreamBrandKey = Symbol('upstream-brand');

export const useUpstreamBrand = () => {
  setContext(upstreamBrandKey, true);
};

export const isUpstreamBrand = () => getContext<boolean | undefined>(upstreamBrandKey) === true;

const themedLogos: Partial<Record<string, Record<string, string>>> = {
  stacked: { light: stackedLight, dark: stackedDark },
  inline: { light: inlineLight, dark: inlineDark },
  'stacked-futo': { light: futoLight, dark: futoDark },
};

export const upstreamLogo = (variant: string, theme: string) => themedLogos[variant]?.[theme] ?? icon;
