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
};

export const upstreamLogoFiles = ['immich-logo-futo-light.svg', 'immich-logo-futo-dark.svg'];

const logoComponentEdits = [
  [
    '<script lang="ts">',
    (upstreamBrandModule: string) =>
      `<script lang="ts">\n  import { isUpstreamBrand, upstreamLogo } from ${JSON.stringify(upstreamBrandModule)};`,
  ],
  [
    'const src = $derived(logoManager.getLogo(variant, themeManager.value));',
    () =>
      'const upstreamBrand = isUpstreamBrand();\n  const src = $derived(upstreamBrand ? upstreamLogo(variant, themeManager.value) : logoManager.getLogo(variant, themeManager.value));',
  ],
  ['alt="Immich logo"', () => `alt={upstreamBrand ? "Immich logo" : ${JSON.stringify(productLogoAlt)}}`],
] as const;

export const brandLogoComponent = (code: string, upstreamBrandModule: string) => {
  let branded = code;
  for (const [upstream, replacement] of logoComponentEdits) {
    if (!branded.includes(upstream)) {
      throw new Error(`${productName} branding: ${upstream} not found in the @immich/ui Logo component`);
    }
    branded = branded.replace(upstream, () => replacement(upstreamBrandModule));
  }

  return branded;
};

const supporterBadgeLogoImport = "import Logo from '../Logo/Logo.svelte';";

export const keepUpstreamLogoInSupporterBadge = (code: string, upstreamLogoComponent: string) => {
  if (!code.includes(supporterBadgeLogoImport)) {
    throw new Error(
      `${productName} branding: ${supporterBadgeLogoImport} not found in the @immich/ui SupporterBadge component`,
    );
  }

  return code.replace(supporterBadgeLogoImport, () => `import Logo from ${JSON.stringify(upstreamLogoComponent)};`);
};

export type BrandFiles = {
  brandAsset: (file: string) => string;
  upstreamLogoComponent: string;
  upstreamBrandModule: string;
  futoUiShim: string;
};

const uiAsset = /[/\\]@immich[/\\]ui[/\\]dist[/\\]assets[/\\]([^/\\?]+)(\?.*)?$/;
const uiLogoComponent = /[/\\]@immich[/\\]ui[/\\]dist[/\\]components[/\\]Logo[/\\]Logo\.svelte$/;
const uiSupporterBadge = /[/\\]@immich[/\\]ui[/\\]dist[/\\]components[/\\]SupporterBadge[/\\]SupporterBadge\.svelte$/;
const dependency = /[/\\]node_modules[/\\]/;
const futoBackupsFile = /[/\\]@futo-org[/\\]backups-orchestrator-ui[/\\]/;
const futoBackupsPrebundle = /[/\\]\.vite[/\\].*[/\\]@futo-org_backups-orchestrator-ui\.js$/;

export const resolveBrandId = (source: string, importer: string, files: BrandFiles) => {
  if (source === '@immich/ui' && (futoBackupsFile.test(importer) || futoBackupsPrebundle.test(importer))) {
    return files.futoUiShim;
  }

  if (!dependency.test(importer)) {
    return null;
  }

  const match = uiAsset.exec(source);
  const replacement = match ? brandAssets[match[1]] : undefined;
  if (!match || !replacement) {
    return null;
  }

  return files.brandAsset(replacement) + (match[2] ?? '');
};

export const transformBrandCode = (code: string, id: string, files: BrandFiles) => {
  if (futoBackupsFile.test(id) || futoBackupsPrebundle.test(id)) {
    return null;
  }

  if (uiLogoComponent.test(id)) {
    return brandLogoComponent(code, files.upstreamBrandModule);
  }

  if (uiSupporterBadge.test(id)) {
    return keepUpstreamLogoInSupporterBadge(code, files.upstreamLogoComponent);
  }

  return null;
};
