import { invalidateAlbums } from '#lib/queries/album.query.ts';
import {
  AlbumFilter,
  AlbumGroupBy,
  AlbumSortBy,
  AlbumViewMode,
  SortOrder,
  albumViewSettings,
  type AlbumViewSettings,
} from '#lib/stores/preferences.store.ts';
import { getCountryGroupId } from '#lib/utils/album-place.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import type { AlbumPlaceResponseDto } from '@immich/sdk';
import { get } from 'svelte/store';
import { afterEach, beforeEach, describe, expect } from 'vitest';
import { page } from 'vitest/browser';
import SharingPage from '../sharing/+page.svelte';
import { load as loadSharingPage } from '../sharing/+page.ts';
import AlbumsPage from './+page.svelte';
import { load as loadAlbumsPage } from './+page.ts';

const viewSettings = (settings: Partial<AlbumViewSettings> = {}): AlbumViewSettings => ({
  view: AlbumViewMode.Cover,
  filter: AlbumFilter.All,
  groupBy: AlbumGroupBy.Place,
  groupOrder: SortOrder.Asc,
  sortBy: AlbumSortBy.Title,
  sortOrder: SortOrder.Asc,
  collapsedGroups: {},
  ...settings,
});

const groupHeaders = () => page.getByRole('main').getByRole('button', { expanded: true });
const groupHeader = (name: string) => page.getByRole('main').getByRole('button').filter({ hasText: name });
const groupHeaderTexts = () =>
  page
    .getByRole('main')
    .getByRole('button')
    .elements()
    .filter((element) => element.hasAttribute('aria-expanded'))
    .map((element) => element.querySelector('span')?.textContent);

describe('albums grouped by place', () => {
  let initialSettings: AlbumViewSettings;

  beforeEach(() => {
    initialSettings = structuredClone(get(albumViewSettings));
  });

  afterEach(() => {
    albumViewSettings.set(initialSettings);
  });

  test('shows one group per country, then several places, then no location', async ({
    data,
    api,
    render,
    settle,
    app,
  }) => {
    const paris = factory.album({ albumName: 'Paris' });
    const rome = factory.album({ albumName: 'Rome' });
    const roadTrip = factory.album({ albumName: 'Road trip' });
    const scans = factory.album({ albumName: 'Scans' });
    data.addAlbums([scans, roadTrip, rome, paris]);
    const places: AlbumPlaceResponseDto[] = [
      { albumId: rome.id, country: 'Italy', countryCount: 1 },
      { albumId: paris.id, country: 'France', countryCount: 2 },
      { albumId: roadTrip.id, country: null, countryCount: 3 },
    ];
    api.on({ getAlbumPlaces: () => ({ json: places }) });
    albumViewSettings.set(viewSettings());

    await render(AlbumsPage, loadAlbumsPage);
    await settle();

    expect(api.getAlbumPlaces).toHaveBeenCalledWith({});
    await expect.element(groupHeader('France')).toBeVisible();
    expect(groupHeaderTexts()).toEqual(['France', 'Italy', 'several_places', 'no_location']);
    for (const name of ['Paris', 'Rome', 'Road trip', 'Scans']) {
      await expect.element(app.albums.card(name)).toBeVisible();
    }
  });

  test('follows the descending group order for the countries only', async ({ data, api, render, settle }) => {
    const paris = factory.album({ albumName: 'Paris' });
    const rome = factory.album({ albumName: 'Rome' });
    const scans = factory.album({ albumName: 'Scans' });
    data.addAlbums([paris, rome, scans]);
    api.on({
      getAlbumPlaces: () => ({
        json: [
          { albumId: rome.id, country: 'Italy', countryCount: 1 },
          { albumId: paris.id, country: 'France', countryCount: 1 },
        ],
      }),
    });
    albumViewSettings.set(viewSettings({ groupOrder: SortOrder.Desc }));

    await render(AlbumsPage, loadAlbumsPage);
    await settle();

    expect(api.getAlbumPlaces).toHaveBeenCalledWith({});
    await expect.element(groupHeader('Italy')).toBeVisible();
    expect(groupHeaderTexts()).toEqual(['Italy', 'France', 'no_location']);
  });

  test('collapses a place group like the other groupings', async ({ data, api, render, settle, app }) => {
    const paris = factory.album({ albumName: 'Paris' });
    const rome = factory.album({ albumName: 'Rome' });
    data.addAlbums([paris, rome]);
    api.on({
      getAlbumPlaces: () => ({
        json: [
          { albumId: rome.id, country: 'Italy', countryCount: 1 },
          { albumId: paris.id, country: 'France', countryCount: 1 },
        ],
      }),
    });
    albumViewSettings.set(viewSettings());

    await render(AlbumsPage, loadAlbumsPage);
    await settle();
    await groupHeader('France').click();

    expect(api.getAlbumPlaces).toHaveBeenCalledWith({});
    await expect.element(app.albums.card('Paris')).not.toBeInTheDocument();
    await expect.element(app.albums.card('Rome')).toBeVisible();
    expect(get(albumViewSettings).collapsedGroups).toEqual({ [AlbumGroupBy.Place]: [getCountryGroupId('France')] });
  });

  test('shows the albums without groups when the places cannot be loaded', async ({
    data,
    api,
    render,
    settle,
    app,
  }) => {
    data.addAlbums([factory.album({ albumName: 'Paris' }), factory.album({ albumName: 'Rome' })]);
    api.on({ getAlbumPlaces: () => ({ status: 500, json: { message: 'Internal server error' } }) });
    albumViewSettings.set(viewSettings());

    await render(AlbumsPage, loadAlbumsPage);
    await settle();

    expect(api.getAlbumPlaces).toHaveBeenCalledWith({});
    await expect.element(app.albums.card('Paris')).toBeVisible();
    await expect.element(app.albums.card('Rome')).toBeVisible();
    expect(groupHeaders().elements()).toHaveLength(0);
    expect(page.getByText('no_location').elements()).toHaveLength(0);
  });

  test('reads the places again when the albums are refreshed here', async ({ data, api, render, settle, app }) => {
    const paris = factory.album({ albumName: 'Paris' });
    data.addAlbums(paris);
    let country = 'France';
    api.on({ getAlbumPlaces: () => ({ json: [{ albumId: paris.id, country, countryCount: 1 }] }) });
    albumViewSettings.set(viewSettings());

    await render(AlbumsPage, loadAlbumsPage);
    await settle();
    await expect.element(groupHeader('France')).toBeVisible();
    country = 'Italy';
    await invalidateAlbums();
    await settle();

    expect(api.getAlbumPlaces).toHaveBeenCalledWith({});
    expect(api.getAlbumPlaces.calls).toHaveLength(2);
    await expect.element(groupHeader('Italy')).toBeVisible();
    expect(groupHeaderTexts()).toEqual(['Italy']);
    await expect.element(app.albums.card('Paris')).toBeVisible();
  });

  test('does not read the places for another grouping', async ({ data, api, render, settle, app }) => {
    data.addAlbums(factory.album({ albumName: 'Paris' }));
    albumViewSettings.set(viewSettings({ groupBy: AlbumGroupBy.Owner }));

    await render(AlbumsPage, loadAlbumsPage);
    await settle();

    await expect.element(app.albums.card('Paris')).toBeVisible();
    expect(api.getAlbumPlaces.calls).toHaveLength(0);
  });

  test('offers the place grouping in the group menu', async ({ data, api, render, settle }) => {
    data.addAlbums(factory.album({ albumName: 'Paris' }));
    api.on({ getAlbumPlaces: () => ({ json: [] }) });
    albumViewSettings.set(viewSettings());

    await render(AlbumsPage, loadAlbumsPage);
    await settle();

    expect(api.getAlbumPlaces).toHaveBeenCalledWith({});
    await expect.element(page.getByText('group_country', { exact: true }).first()).toBeInTheDocument();
  });

  test('keeps the sharing page without groups and without reading the places', async ({
    data,
    api,
    render,
    settle,
    app,
  }) => {
    data.addAlbums(factory.album({ albumName: 'Shared trip', shared: true }));
    albumViewSettings.set(viewSettings());

    await render(SharingPage, loadSharingPage);
    await settle();

    await expect.element(app.albums.card('Shared trip')).toBeVisible();
    expect(api.getAlbumPlaces.calls).toHaveLength(0);
    expect(groupHeaders().elements()).toHaveLength(0);
  });
});
