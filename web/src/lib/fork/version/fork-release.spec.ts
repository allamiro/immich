import serverStatus from '#lib/components/shared-components/side-bar/ServerStatus.svelte?raw';
import {
  forkLatestReleaseUrl,
  forkReleaseName,
  forkReleasesPageUrl,
  forkVersionCheckHost,
} from '#lib/fork/version/fork-release.ts';
import versionAnnouncementModal from '#lib/modals/VersionAnnouncementModal.svelte?raw';
import versionAnnouncement from '../../../routes/VersionAnnouncement.svelte?raw';
import newVersionCheckSettings from '../../../routes/admin/system-settings/NewVersionCheckSettings.svelte?raw';
import onboardingServerPrivacy from '../../../routes/auth/onboarding/OnboardingServerPrivacy.svelte?raw';

const version = { major: 3, minor: 4, patch: 2, featureLevel: 1 };

describe('fork release links', () => {
  it('names a fork release by its fork number', () => {
    expect(forkReleaseName({ ...version, prerelease: 12 })).toBe('v3.4.2-fork.12');
  });

  it('names a version without a fork number plainly', () => {
    expect(forkReleaseName({ ...version, prerelease: null })).toBe('v3.4.2');
  });

  it('links releases to the fork repository', () => {
    expect(forkReleasesPageUrl).toBe('https://github.com/allamiro/immich/releases');
    expect(forkLatestReleaseUrl).toBe('https://github.com/allamiro/immich/releases/latest');
  });

  it('names GitHub as the host the version check talks to', () => {
    expect(forkVersionCheckHost).toBe('api.github.com');
  });

  it.each([
    ['ServerStatus.svelte', serverStatus],
    ['VersionAnnouncement.svelte', versionAnnouncement],
    ['VersionAnnouncementModal.svelte', versionAnnouncementModal],
    ['NewVersionCheckSettings.svelte', newVersionCheckSettings],
    ['OnboardingServerPrivacy.svelte', onboardingServerPrivacy],
  ])('%s points at the fork, not at Immich', (_name, source) => {
    expect(source).not.toContain('version.immich.cloud');
    expect(source).not.toContain('immich-app/immich/releases');
  });

  it("does not sign the announcement with the name of Immich's founder", () => {
    expect(versionAnnouncementModal).not.toContain('version_announcement_closing');
  });
});
