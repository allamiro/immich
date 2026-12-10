export const productName = 'Allamiro Photos';

export const productLogoAlt = `${productName} logo`;

export const documentTitle = (title?: string) => {
  if (!title) {
    return `Web - ${productName}`;
  }

  return title === productName ? productName : `${title} - ${productName}`;
};

export const brandAssets: Partial<Record<string, string>> = {
  'immich-logo.svg': 'mark.svg',
  'immich-logo-inline-light.svg': 'lockup-light.svg',
  'immich-logo-inline-dark.svg': 'lockup-dark.svg',
  'immich-logo-stacked-light.svg': 'stacked-light.svg',
  'immich-logo-stacked-dark.svg': 'stacked-dark.svg',
  'immich-logo-futo-light.svg': 'stacked-light.svg',
  'immich-logo-futo-dark.svg': 'stacked-dark.svg',
};

const upstreamLogoAlt = 'alt="Immich logo"';

export const brandLogoComponent = (code: string) => {
  if (!code.includes(upstreamLogoAlt)) {
    throw new Error(`${productName} branding: ${upstreamLogoAlt} not found in the @immich/ui Logo component`);
  }

  return code.replaceAll(upstreamLogoAlt, () => `alt="${productLogoAlt}"`);
};
