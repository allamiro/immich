import { SemVer } from 'semver';
import type { MockInstance } from 'vitest';
import { ReleaseChannel } from 'src/enum.js';
import {
  fetchLatestForkRelease,
  forkReleasesApiUrl,
  forkVersionResponse,
  isForkReleaseNewer,
} from 'src/fork/version/fork-release.js';

const releasesUrl = 'https://api.github.test/repos/owner/repo/releases';

const jsonResponse = (body: unknown) => Response.json(body);

describe('fork release check', () => {
  let fetchMock: MockInstance<typeof fetch>;

  beforeEach(() => {
    fetchMock = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('asks the fork repository on GitHub, not the Immich version service', () => {
    expect(forkReleasesApiUrl).toBe('https://api.github.com/repos/allamiro/immich/releases');
  });

  describe(fetchLatestForkRelease.name, () => {
    it('reads the latest release for the stable channel', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ tag_name: 'v3.4.2-fork.12', published_at: '2026-12-16T10:00:00Z', draft: false }),
      );

      await expect(fetchLatestForkRelease(releasesUrl, ReleaseChannel.Stable)).resolves.toEqual({
        version: 'v3.4.2-fork.12',
        published_at: '2026-12-16T10:00:00Z',
      });
      expect(fetchMock).toHaveBeenCalledWith(`${releasesUrl}/latest`, expect.anything());
    });

    it('takes the newest published release, prereleases included, for the release candidate channel', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse([
          { tag_name: 'v3.5.0-fork.0', published_at: '2026-12-17T10:00:00Z', draft: true },
          { tag_name: 'v3.4.3-fork.1', published_at: '2026-12-16T12:00:00Z', draft: false },
          { tag_name: 'v3.4.2-fork.12', published_at: '2026-12-16T10:00:00Z', draft: false },
        ]),
      );

      await expect(fetchLatestForkRelease(releasesUrl, ReleaseChannel.ReleaseCandidate)).resolves.toEqual({
        version: 'v3.4.3-fork.1',
        published_at: '2026-12-16T12:00:00Z',
      });
      expect(fetchMock).toHaveBeenCalledWith(`${releasesUrl}?per_page=20`, expect.anything());
    });

    it('sends a fixed client name and nothing about the server', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ tag_name: 'v3.4.2-fork.12', published_at: '', draft: false }));

      await fetchLatestForkRelease(releasesUrl, ReleaseChannel.Stable);

      const [url, init] = fetchMock.mock.calls[0];
      expect(String(url)).not.toContain('version');
      expect(init?.headers).toEqual({
        Accept: 'application/vnd.github+json',
        'User-Agent': 'allamiro-photos-server',
        'X-GitHub-Api-Version': '2022-11-28',
      });
    });

    it('fails when GitHub answers with an error', async () => {
      fetchMock.mockResolvedValue(new Response('rate limited', { status: 403 }));

      await expect(fetchLatestForkRelease(releasesUrl, ReleaseChannel.Stable)).rejects.toThrow(
        'Version check request failed with status 403: rate limited',
      );
    });

    it('fails when the release candidate channel has only drafts', async () => {
      fetchMock.mockResolvedValue(jsonResponse([{ tag_name: 'v3.5.0-fork.0', published_at: '', draft: true }]));

      await expect(fetchLatestForkRelease(releasesUrl, ReleaseChannel.ReleaseCandidate)).rejects.toThrow(
        'The fork has no published release',
      );
    });
  });

  describe(isForkReleaseNewer.name, () => {
    it.each([
      ['3.4.2-fork.11', 'v3.4.2-fork.12', true],
      ['3.4.2-fork.11', 'v3.4.3-fork.1', true],
      ['3.4.2-fork.11', 'v3.5.0-fork.1', true],
      ['3.4.2-fork.11', 'v3.4.2-fork.11', false],
      ['3.4.2-fork.11', 'v3.4.2-fork.10', false],
      ['3.4.2-fork.11', 'v3.4.1-fork.3', false],
      ['3.0.0', 'v100.0.0-fork.1', true],
      ['3.4.2-fork.11', 'v3.4.2', false],
      ['3.4.2-fork.11', 'v100.0.0', false],
      ['3.4.2-fork.11', 'v3.4.3-rc.1', false],
      ['3.4.2-fork.11', 'v3.5.0-rc.1-fork.1', true],
      ['3.5.0-rc.1-fork.1', 'v3.5.0-rc.2-fork.1', true],
      ['3.5.0-rc.1-fork.1', 'v3.5.0-fork.1', true],
      ['3.5.0-rc.1-fork.1', 'v3.5.0-rc.1-fork.1', false],
      ['3.4.2-fork.11', '3.4.2-fork.12', false],
    ])('compares the running %s with the release %s', (current, release, expected) => {
      expect(isForkReleaseNewer(new SemVer(current), release, ReleaseChannel.ReleaseCandidate)).toBe(expected);
    });

    it.each([
      ['3.4.2-fork.11', 'v3.5.0-rc.1-fork.1', false],
      ['3.5.0-rc.1-fork.1', 'v3.5.0-rc.2-fork.1', false],
      ['3.4.2-fork.11', 'v3.4.2-fork.12', true],
      ['3.5.0-rc.1-fork.1', 'v3.5.0-fork.1', true],
    ])('on the stable channel compares the running %s with the release %s', (current, release, expected) => {
      expect(isForkReleaseNewer(new SemVer(current), release, ReleaseChannel.Stable)).toBe(expected);
    });
  });

  describe(forkVersionResponse.name, () => {
    it.each([
      ['v3.4.2-fork.12', 3, 4, 2, 12],
      ['3.4.2-fork.11', 3, 4, 2, 11],
      ['v3.5.0-rc.1-fork.1', 3, 5, 0, 1],
      ['v3.4.2', 3, 4, 2, null],
    ])('carries the fork number of %s as a number', (version, major, minor, patch, prerelease) => {
      expect(forkVersionResponse(version)).toEqual({
        major,
        minor,
        patch,
        prerelease,
        featureLevel: expect.any(Number),
      });
    });
  });
});
