import type { ServerVersionResponseDto } from '@immich/sdk';

const forkReleasesPage = 'https://github.com/allamiro/immich/releases';

export const forkVersionCheckHost = 'api.github.com';

export const forkLatestReleaseUrl = `${forkReleasesPage}/latest`;

export const forkReleaseName = ({ major, minor, patch, prerelease }: ServerVersionResponseDto) =>
  `v${major}.${minor}.${patch}${prerelease === null ? '' : `-fork.${prerelease}`}`;

export const forkReleaseUrl = (releaseName: string) => `${forkReleasesPage}/tag/${releaseName}`;
