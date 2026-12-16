import { SemVer, compare } from 'semver';
import { ServerVersionResponseDto } from 'src/dtos/server.dto.js';
import { ReleaseChannel } from 'src/enum.js';

export const forkReleasesApiUrl = 'https://api.github.com/repos/allamiro/immich/releases';

const releaseListSize = 20;

const githubRequestHeaders = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'allamiro-photos-server',
  'X-GitHub-Api-Version': '2022-11-28',
};

type GithubRelease = {
  tag_name: string;
  published_at: string;
  draft: boolean;
};

export type ForkRelease = {
  version: string;
  published_at: string;
};

const releaseRequestUrl = (releasesUrl: string, channel: ReleaseChannel) =>
  channel === ReleaseChannel.ReleaseCandidate ? `${releasesUrl}?per_page=${releaseListSize}` : `${releasesUrl}/latest`;

const newestPublished = (body: GithubRelease | GithubRelease[]) =>
  Array.isArray(body) ? body.find((release) => !release.draft) : body;

export const fetchLatestForkRelease = async (releasesUrl: string, channel: ReleaseChannel): Promise<ForkRelease> => {
  const response = await fetch(releaseRequestUrl(releasesUrl, channel), { headers: githubRequestHeaders });
  if (!response.ok) {
    throw new Error(`Version check request failed with status ${response.status}: ${await response.text()}`);
  }

  const release = newestPublished((await response.json()) as GithubRelease | GithubRelease[]);
  if (!release) {
    throw new Error('The fork has no published release');
  }

  return { version: release.tag_name, published_at: release.published_at };
};

const forkReleaseTag = /^v(\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?)-fork\.(\d+)$/;
const forkSuffix = /-fork\.(\d+)$/;

const runningRelease = ({ version }: SemVer) => {
  const fork = forkSuffix.exec(version);
  return { base: new SemVer(version.replace(forkSuffix, '')), fork: fork ? Number(fork[1]) : 0 };
};

const isReleaseCandidate = (base: string) => base.includes('-');

export const isForkReleaseNewer = (current: SemVer, releaseVersion: string, channel: ReleaseChannel) => {
  const release = forkReleaseTag.exec(releaseVersion);
  if (!release || (channel === ReleaseChannel.Stable && isReleaseCandidate(release[1]))) {
    return false;
  }

  const running = runningRelease(current);
  const baseOrder = compare(release[1], running.base);
  return baseOrder > 0 || (baseOrder === 0 && Number(release[2]) > running.fork);
};

export const forkVersionResponse = (version: string) => {
  const release = forkReleaseTag.exec(version.startsWith('v') ? version : `v${version}`);
  if (!release) {
    return ServerVersionResponseDto.fromSemVer(new SemVer(version));
  }

  return { ...ServerVersionResponseDto.fromSemVer(new SemVer(release[1])), prerelease: Number(release[2]) };
};
