import { SemVer, intersects } from 'semver';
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

const forkReleaseTag = /^v?\d+\.\d+\.\d+-fork\.\d+$/;

export const isForkReleaseNewer = (current: SemVer, releaseVersion: string) =>
  forkReleaseTag.test(releaseVersion) && intersects(`>${current.version}`, releaseVersion, { includePrerelease: true });
