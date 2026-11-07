import { QueryParameter } from '#lib/constants.ts';
import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
import { searchManager } from '#lib/managers/search-manager.svelte.ts';
import { searchResultsOrderManager } from '#lib/managers/search-results-order-manager.svelte.ts';
import { Route } from '#lib/route.ts';
import { locale } from '#lib/stores/preferences.store.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { setPage } from '#test/unit/mocks/app-state.svelte.ts';
import { AssetOrder } from '@immich/sdk';
import { afterEach, beforeEach, describe, expect } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import Page from './+page.svelte';
import { load } from './+page.ts';

const holiday = factory.tag({ name: 'holiday' });
const family = factory.tag({ name: 'family' });

test.beforeEach(({ data }) => {
  data.setPreferences(factory.preferences({ tags: { enabled: true, sidebarWeb: true } })).addTags([holiday, family]);
});

test.afterEach(() => {
  searchManager.reset();
  assetMultiSelectManager.clear();
});

test('removing a chip drops the tag and keeps focus in the panel', async ({ router, render, settle, app }) => {
  await router.goto(Route.search({ tagIds: [holiday.id, family.id] }));
  await render(Page, load);
  await settle();
  await app.search.openFilter('tag_plus_more_tags');

  await app.search.tags.chip('holiday').click();

  await expect.element(app.search.tags.chip('holiday')).not.toBeInTheDocument();
  await expect.element(app.search.tags.chip('family')).toBeVisible();
  expect([...(searchManager.filter.tagIds ?? [])]).toEqual([family.id]);
  expect(app.search.tags.section().element().contains(document.activeElement)).toBe(true);
});

test('untagged replaces the tags and toggling it off restores none', async ({ router, render, settle, app }) => {
  await router.goto(Route.search({ tagIds: [holiday.id] }));
  await render(Page, load);
  await settle();
  await app.search.openFilter('holiday');

  await app.search.tags.untaggedButton().click();
  expect(searchManager.filter.tagIds).toBeNull();
  await expect.element(app.search.tags.chip('holiday')).not.toBeInTheDocument();

  await app.search.tags.untaggedButton().click();
  expect([...(searchManager.filter.tagIds ?? [])]).toEqual([]);
});

test('unknown city searches for a missing city', async ({ router, render, settle, api, app }) => {
  api.on({
    getSearchSuggestions: ({ params }) => ({ json: (params.includeNull ? [null] : []) as unknown as string[] }),
  });
  await router.goto(Route.search({ isFavorite: true }));
  await render(Page, load);
  await settle();
  await app.search.openFilter('places');
  await app.search.pick('city', 'unknown');

  await app.search.submit();

  expect(JSON.parse(router.url.searchParams.get(QueryParameter.QUERY) ?? '{}')).toMatchObject({ city: null });
});

describe('results in date order', () => {
  const takenAt = (localDateTime: string, fileCreatedAt = localDateTime) =>
    factory.asset({ isFavorite: true, localDateTime, fileCreatedAt });

  const headings = () => page.getByRole('heading', { level: 2 });
  const headingTexts = () =>
    headings()
      .elements()
      .map((element) => element.textContent?.trim());
  const orderSelect = () => page.getByRole('button', { name: 'display_order', exact: true });
  const isBefore = (first: Element, second: Element) =>
    (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

  beforeEach(() => {
    locale.set('en');
  });

  afterEach(() => {
    locale.set('default');
    sessionStorage.removeItem('search-results-order');
    searchResultsOrderManager.reset();
  });

  test('groups metadata results under day headings, newest first', async ({ data, router, render, settle, api }) => {
    data.addAssets([
      takenAt('2021-06-01T09:00:00.000Z'),
      takenAt('2022-01-01T08:00:00.000Z'),
      takenAt('2022-01-01T20:00:00.000Z'),
    ]);
    await router.goto(Route.search({ isFavorite: true }));

    await render(Page, load);
    await settle();

    await expect.poll(headingTexts).toEqual(['Sat, Jan 1, 2022', 'Tue, Jun 1, 2021']);
    await expect.element(page.getByRole('heading', { level: 1, name: 'search' })).toBeInTheDocument();
    await expect.element(orderSelect()).toHaveTextContent('newest_first');
    expect(api.searchAssets).toHaveBeenCalledWith({ body: expect.objectContaining({ order: AssetOrder.Desc }) });
  });

  test('each day heading comes right before its own photos', async ({ data, router, render, settle, app }) => {
    const newer = takenAt('2022-01-01T08:00:00.000Z');
    const older = takenAt('2021-06-01T09:00:00.000Z');
    data.addAssets([newer, older]);
    await router.goto(Route.search({ isFavorite: true }));

    await render(Page, load);
    await settle();
    await expect.poll(headingTexts).toHaveLength(2);

    const [newerHeading, olderHeading] = headings().elements();
    expect(isBefore(newerHeading, app.gallery.thumbnail(newer).element())).toBe(true);
    expect(isBefore(app.gallery.thumbnail(newer).element(), olderHeading)).toBe(true);
    expect(isBefore(olderHeading, app.gallery.thumbnail(older).element())).toBe(true);
  });

  test('groups by the local day the photo was taken', async ({ data, router, render, settle, app }) => {
    const eveningInLosAngeles = takenAt('2022-03-04T23:30:00.000Z', '2022-03-05T07:30:00.000Z');
    const nightInBerlin = takenAt('2022-03-05T01:00:00.000Z', '2022-03-05T00:00:00.000Z');
    data.addAssets([eveningInLosAngeles, nightInBerlin]);
    await router.goto(Route.search({ isFavorite: true }));

    await render(Page, load);
    await settle();

    await expect.poll(headingTexts).toEqual(['Sat, Mar 5, 2022', 'Fri, Mar 4, 2022']);
    const [fifthHeading, fourthHeading] = headings().elements();
    expect(isBefore(fifthHeading, app.gallery.thumbnail(nightInBerlin).element())).toBe(true);
    expect(isBefore(app.gallery.thumbnail(nightInBerlin).element(), fourthHeading)).toBe(true);
    expect(isBefore(fourthHeading, app.gallery.thumbnail(eveningInLosAngeles).element())).toBe(true);
  });

  test('oldest first reloads the results in ascending order and is kept for the session', async ({
    data,
    router,
    render,
    settle,
    api,
  }) => {
    data.addAssets([takenAt('2021-06-01T09:00:00.000Z'), takenAt('2022-01-01T08:00:00.000Z')]);
    await router.goto(Route.search({ isFavorite: true }));
    await render(Page, load);
    await settle();

    await orderSelect().click();
    await page.getByRole('option', { name: 'oldest_first', exact: true }).click();
    await settle();

    expect(api.searchAssets).toHaveBeenCalledWith({
      body: expect.objectContaining({ order: AssetOrder.Asc, page: 1 }),
    });
    expect(api.searchAssets.calls.at(-1)?.body).toMatchObject({ order: AssetOrder.Asc });
    await expect.poll(headingTexts).toEqual(['Tue, Jun 1, 2021', 'Sat, Jan 1, 2022']);
    await expect.element(orderSelect()).toHaveTextContent('oldest_first');
    expect(searchResultsOrderManager.order).toBe(AssetOrder.Asc);
    expect(sessionStorage.getItem('search-results-order')).toBe(AssetOrder.Asc);
  });

  test('a saved order is used for the next search', async ({ data, router, render, settle, api }) => {
    searchResultsOrderManager.order = AssetOrder.Asc;
    data.addAssets(takenAt('2022-01-01T08:00:00.000Z'));
    await router.goto(Route.search({ isFavorite: true }));

    await render(Page, load);
    await settle();

    expect(api.searchAssets).toHaveBeenCalledWith({ body: expect.objectContaining({ order: AssetOrder.Asc }) });
    await expect.element(orderSelect()).toHaveTextContent('oldest_first');
  });

  test('smart search keeps relevance order without day headings', async ({ data, router, render, settle, api }) => {
    data.userConfig.machineLearning.enabled = true;
    searchResultsOrderManager.order = AssetOrder.Asc;
    data.addAssets([takenAt('2021-06-01T09:00:00.000Z'), takenAt('2022-01-01T08:00:00.000Z')]);
    await router.goto(Route.search({ query: 'beach' }));

    await render(Page, load);
    await settle();

    await expect.element(page.getByText('sorted_by_relevance')).toBeVisible();
    expect(headings().elements()).toHaveLength(0);
    expect(orderSelect().elements()).toHaveLength(0);
    expect(api.searchSmart).toHaveBeenCalledWith({ body: expect.not.objectContaining({ order: expect.anything() }) });
  });

  test('shift-click selects a range across days', async ({ data, router, render, settle, app }) => {
    const first = takenAt('2022-01-02T09:00:00.000Z');
    const middle = takenAt('2022-01-01T09:00:00.000Z');
    const last = takenAt('2021-12-31T09:00:00.000Z');
    const outside = takenAt('2021-12-30T09:00:00.000Z');
    data.addAssets([first, middle, last, outside]);
    await router.goto(Route.search({ isFavorite: true }));
    await render(Page, load);
    await settle();
    await expect.poll(headingTexts).toHaveLength(4);

    await app.gallery.select(first);
    await userEvent.keyboard('{Shift>}');
    await app.gallery.thumbnail(last).click();
    await userEvent.keyboard('{/Shift}');

    expect(assetMultiSelectManager.assets.map(({ id }) => id).toSorted()).toEqual(
      [first.id, middle.id, last.id].toSorted(),
    );
  });

  test('arrow keys move between photos of different days', async ({ data, router, render, settle, app }) => {
    const newer = takenAt('2022-01-02T09:00:00.000Z');
    const older = takenAt('2022-01-01T09:00:00.000Z');
    data.addAssets([newer, older]);
    await router.goto(Route.search({ isFavorite: true }));
    await render(Page, load);
    await settle();
    await expect.poll(headingTexts).toHaveLength(2);

    (app.gallery.thumbnail(newer).element() as HTMLElement).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(app.gallery.thumbnail(older).element());

    await userEvent.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(app.gallery.thumbnail(newer).element());
  });

  test('the order control keeps focus while the new order loads', async ({ data, router, render, settle }) => {
    data.addAssets([takenAt('2021-06-01T09:00:00.000Z'), takenAt('2022-01-01T08:00:00.000Z')]);
    await router.goto(Route.search({ isFavorite: true }));
    await render(Page, load);
    await settle();
    const control = orderSelect().element();

    await orderSelect().click();
    await page.getByRole('option', { name: 'oldest_first', exact: true }).click();
    await settle();

    expect(orderSelect().element()).toBe(control);
    expect(document.activeElement).toBe(control);
    await expect.poll(headingTexts).toEqual(['Tue, Jun 1, 2021', 'Sat, Jan 1, 2022']);
  });

  test('an unknown saved order falls back to newest first', async ({ data, router, render, settle, api }) => {
    sessionStorage.setItem('search-results-order', 'sideways');
    searchResultsOrderManager.reset();
    data.addAssets([takenAt('2021-06-01T09:00:00.000Z'), takenAt('2022-01-01T08:00:00.000Z')]);
    await router.goto(Route.search({ isFavorite: true }));

    await render(Page, load);
    await settle();

    expect(api.searchAssets).toHaveBeenCalledWith({ body: expect.objectContaining({ order: AssetOrder.Desc }) });
    await expect.element(orderSelect()).toHaveTextContent('newest_first');
    await expect.poll(headingTexts).toEqual(['Sat, Jan 1, 2022', 'Tue, Jun 1, 2021']);
  });

  test('a day split over several pages gets one heading', async ({ data, router, render, settle, api, app }) => {
    const sameDay = ['2022-01-01T20:00:00.000Z', '2022-01-01T14:00:00.000Z', '2022-01-01T08:00:00.000Z'].map(
      (localDateTime) => takenAt(localDateTime),
    );
    data.addAssets(sameDay);
    await router.goto(Route.search({ isFavorite: true, size: 2 }));

    await render(Page, load);
    await settle();

    await expect.poll(() => app.gallery.thumbnails.all()).toHaveLength(3);
    expect(api.searchAssets).toHaveBeenCalledWith({ body: expect.objectContaining({ page: 2 }) });
    await expect.poll(headingTexts).toEqual(['Sat, Jan 1, 2022']);
  });

  test('selection and arrow keys follow the local days, not the UTC order', async ({
    data,
    router,
    render,
    settle,
    app,
  }) => {
    const eveningInLosAngeles = takenAt('2022-03-04T23:30:00.000Z', '2022-03-05T07:30:00.000Z');
    const nightInBerlin = takenAt('2022-03-05T01:00:00.000Z', '2022-03-05T00:00:00.000Z');
    const morningInLosAngeles = takenAt('2022-03-04T08:00:00.000Z', '2022-03-04T16:00:00.000Z');
    const earlier = takenAt('2022-03-01T08:00:00.000Z');
    data.addAssets([eveningInLosAngeles, nightInBerlin, morningInLosAngeles, earlier]);
    await router.goto(Route.search({ isFavorite: true }));
    await render(Page, load);
    await settle();
    await expect.poll(headingTexts).toHaveLength(3);

    (app.gallery.thumbnail(nightInBerlin).element() as HTMLElement).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(app.gallery.thumbnail(eveningInLosAngeles).element());

    await app.gallery.select(nightInBerlin);
    await userEvent.keyboard('{Shift>}');
    await app.gallery.thumbnail(morningInLosAngeles).click();
    await userEvent.keyboard('{/Shift}');

    expect(assetMultiSelectManager.assets.map(({ id }) => id).toSorted()).toEqual(
      [nightInBerlin.id, eveningInLosAngeles.id, morningInLosAngeles.id].toSorted(),
    );
  });

  test('a day heading is not cut off by a narrow photo', async ({ data, router, render, settle }) => {
    data.addAssets([
      factory.asset({ isFavorite: true, width: 300, height: 3000, localDateTime: '2021-06-01T09:00:00.000Z' }),
      factory.asset({ isFavorite: true, width: 300, height: 3000, localDateTime: '2022-01-01T08:00:00.000Z' }),
    ]);
    await router.goto(Route.search({ isFavorite: true }));

    await render(Page, load);
    await settle();
    await expect.poll(headingTexts).toHaveLength(2);

    for (const heading of headings().elements()) {
      const title = heading.querySelector('span')!;
      const text = document.createRange();
      text.selectNodeContents(title);
      expect(text.getBoundingClientRect().width).toBeLessThanOrEqual(heading.getBoundingClientRect().width);
    }
  });

  test('a photo deleted from the keyboard stays gone when the next page loads', async ({
    data,
    router,
    render,
    api,
    app,
  }) => {
    const assets = [
      '2022-01-05T09:00:00.000Z',
      '2022-01-04T09:00:00.000Z',
      '2022-01-03T09:00:00.000Z',
      '2022-01-02T09:00:00.000Z',
      '2022-01-01T09:00:00.000Z',
    ].map((localDateTime) => takenAt(localDateTime));
    data.addAssets(assets);
    const heldPages: (() => void)[] = [];
    api.on({
      searchAssets: async ({ body }) => {
        if ((body.page ?? 1) > 1) {
          await new Promise<void>((resolve) => {
            heldPages.push(resolve);
          });
        }
        return { json: data.searchAssets(body) };
      },
    });
    await router.goto(Route.search({ isFavorite: true, size: 2 }));
    await render(Page, load);
    await expect.poll(() => app.gallery.thumbnails.all()).toHaveLength(2);
    const [deleted] = assets;

    await app.gallery.select(deleted);
    await userEvent.keyboard('{Delete}');
    await expect.element(app.gallery.thumbnail(deleted)).not.toBeInTheDocument();
    expect(api.deleteAssets).toHaveBeenCalledWith({ body: { ids: [deleted.id], force: false } });

    await expect.poll(() => heldPages.length).toBe(1);
    heldPages.shift()?.();
    await expect.poll(() => app.gallery.thumbnails.all()).toHaveLength(3);
    expect(app.gallery.thumbnail(deleted).elements()).toHaveLength(0);
  });

  test('a late response for the previous order is ignored', async ({ data, router, render, settle, api, app }) => {
    const older = takenAt('2021-06-01T09:00:00.000Z');
    const newer = takenAt('2022-01-01T08:00:00.000Z');
    data.addAssets([older, newer]);
    const heldResponses: (() => void)[] = [];
    api.on({
      searchAssets: async ({ body }) => {
        if (body.order === AssetOrder.Desc) {
          await new Promise<void>((resolve) => {
            heldResponses.push(resolve);
          });
        }
        return { json: data.searchAssets(body) };
      },
    });
    await router.goto(Route.search({ isFavorite: true }));
    await render(Page, load);
    await expect.poll(() => heldResponses.length).toBe(1);

    await orderSelect().click();
    await page.getByRole('option', { name: 'oldest_first', exact: true }).click();
    await expect.poll(headingTexts).toEqual(['Tue, Jun 1, 2021', 'Sat, Jan 1, 2022']);
    heldResponses.shift()?.();
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(headingTexts()).toEqual(['Tue, Jun 1, 2021', 'Sat, Jan 1, 2022']);
    expect(app.gallery.thumbnails.all()).toHaveLength(2);
  });

  test('a late response for the previous search terms is ignored', async ({
    data,
    router,
    render,
    settle,
    api,
    app,
  }) => {
    const favorites = [takenAt('2021-06-01T09:00:00.000Z'), takenAt('2022-01-01T08:00:00.000Z')];
    const other = factory.asset({ isFavorite: false, localDateTime: '2022-02-01T08:00:00.000Z' });
    data.addAssets([...favorites, other]);
    const heldResponses: (() => void)[] = [];
    api.on({
      searchAssets: async ({ body }) => {
        if (body.isFavorite) {
          await new Promise<void>((resolve) => {
            heldResponses.push(resolve);
          });
        }
        return { json: data.searchAssets(body) };
      },
    });
    await router.goto(Route.search({ isFavorite: true }));
    await render(Page, load);
    await expect.poll(() => heldResponses.length).toBe(1);

    setPage({ url: new URL(Route.search({ isFavorite: false }), router.url) });
    await expect.poll(() => app.gallery.thumbnails.all()).toHaveLength(1);
    heldResponses.shift()?.();
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(app.gallery.thumbnails.all()).toHaveLength(1);
    expect(app.gallery.thumbnail(other).elements()).toHaveLength(1);
  });
});
