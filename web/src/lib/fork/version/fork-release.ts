import type { ServerVersionResponseDto } from '@immich/sdk';

export const forkReleasesPageUrl = 'https://github.com/allamiro/immich/releases';

export const forkVersionCheckHost = 'api.github.com';

export const forkLatestReleaseUrl = `${forkReleasesPageUrl}/latest`;

export const forkReleaseName = ({ major, minor, patch, prerelease }: ServerVersionResponseDto) =>
  `v${major}.${minor}.${patch}${prerelease === null ? '' : `-fork.${prerelease}`}`;
