import { SemVer } from 'semver';

const FORK_SUFFIX = /[-.]fork\.\d+$/;
const FORK_RELEASE_SUFFIX = /-fork\.\d+$/;
const FORK_RELEASES_URL = 'https://github.com/allamiro/immich/releases';

export const withoutForkSuffix = (version: SemVer) => new SemVer(version.version.replace(FORK_SUFFIX, ''));

export const forkReleaseUrl = ({ version }: SemVer) =>
  FORK_RELEASE_SUFFIX.test(version) ? `${FORK_RELEASES_URL}/tag/v${version}` : FORK_RELEASES_URL;
