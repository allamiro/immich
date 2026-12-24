import { Route } from '#lib/route.ts';
import { factory } from '#test/common/factories.ts';
import { yearMonthOf } from '#test/common/timeline.ts';
import { expect, test } from '#test/medium/fixtures.ts';
import type { AssetFaceResponseDto, PersonResponseDto } from '@immich/sdk';

const face = (person: PersonResponseDto): AssetFaceResponseDto => ({
  id: crypto.randomUUID(),
  imageWidth: 4000,
  imageHeight: 3000,
  boundingBoxX1: 1000,
  boundingBoxY1: 800,
  boundingBoxX2: 1600,
  boundingBoxY2: 1500,
  person,
});

test('switching person from the viewer keeps loading the new timeline', async ({ page, data, api, app }) => {
  const alice = factory.person({ name: 'Alice' });
  const bob = factory.person({ name: 'Bob' });
  const bobAssets = factory.timeline({ years: 1 }).map((asset) => ({ ...asset, people: [bob] }));
  const shared = factory.asset({ people: [alice, bob], fileCreatedAt: '2025-06-01T12:00:00.000Z' });
  data.addAssets([shared, ...bobAssets]);
  api.on({
    getPerson: ({ params }) => ({ json: params.id === bob.id ? bob : alice }),
    getPersonStatistics: ({ params }) => ({ json: { assets: data.timelineAssets({ personId: params.id }).length } }),
    getFaces: () => ({ json: [face(alice), face(bob)] }),
  });
  await page.goto(Route.viewPerson(alice));
  await app.timeline.thumbnail(shared).click();
  await app.viewer.waitForAsset(shared);
  await app.viewer.openDetailPanel();

  await app.viewer.personThumbnail('Bob').click();

  await expect(page).toHaveURL(new RegExp(`/people/${bob.id}`));
  const oldestMonth = yearMonthOf(bobAssets.at(-1)!);
  await app.timeline.scrubber(oldestMonth).click({ force: true });
  await expect.poll(() => app.timeline.renderedMonths()).toContain(oldestMonth);
});
