import { AlbumGroupBy, SortOrder } from '#lib/stores/preferences.store.ts';
import {
  getCountryGroupId,
  getDisplayedAlbumGroupOption,
  groupAlbumsByPlace,
  noLocationGroupId,
  severalPlacesGroupId,
} from '#lib/utils/album-place.ts';
import { factory } from '#test/unit/factories.ts';
import type { AlbumPlaceResponseDto, AlbumResponseDto } from '@immich/sdk';
import { describe, expect, it } from 'vitest';

const labels = { severalPlaces: 'several_places', noLocation: 'no_location' };

const inCountry = (album: AlbumResponseDto, country: string): AlbumPlaceResponseDto => ({
  albumId: album.id,
  country,
  countryCount: 1,
});

const inSeveralPlaces = (album: AlbumResponseDto): AlbumPlaceResponseDto => ({
  albumId: album.id,
  country: null,
  countryCount: 2,
});

const group = (albums: AlbumResponseDto[], places: AlbumPlaceResponseDto[], order = SortOrder.Asc) =>
  groupAlbumsByPlace(albums, places, { order, locale: 'en', labels });

const summarize = (groups: ReturnType<typeof groupAlbumsByPlace>) =>
  groups.map(({ id, name, albums }) => ({ id, name, albums: albums.map(({ albumName }) => albumName) }));

describe('groupAlbumsByPlace', () => {
  it('puts the albums of a country in one group', () => {
    const paris = factory.album({ albumName: 'Paris' });
    const lyon = factory.album({ albumName: 'Lyon' });
    const rome = factory.album({ albumName: 'Rome' });

    const groups = group(
      [paris, rome, lyon],
      [inCountry(paris, 'France'), inCountry(rome, 'Italy'), inCountry(lyon, 'France')],
    );

    expect(summarize(groups)).toEqual([
      { id: getCountryGroupId('France'), name: 'France', albums: ['Paris', 'Lyon'] },
      { id: getCountryGroupId('Italy'), name: 'Italy', albums: ['Rome'] },
    ]);
  });

  it('sorts the countries by name in ascending order', () => {
    const albums = ['Spain', 'Austria', 'Italy'].map((albumName) => factory.album({ albumName }));

    const groups = group(
      albums,
      albums.map((album) => inCountry(album, album.albumName)),
    );

    expect(groups.map(({ name }) => name)).toEqual(['Austria', 'Italy', 'Spain']);
  });

  it('sorts the countries by name in descending order', () => {
    const albums = ['Spain', 'Austria', 'Italy'].map((albumName) => factory.album({ albumName }));

    const groups = group(
      albums,
      albums.map((album) => inCountry(album, album.albumName)),
      SortOrder.Desc,
    );

    expect(groups.map(({ name }) => name)).toEqual(['Spain', 'Italy', 'Austria']);
  });

  it('sorts the countries with the given locale', () => {
    const albums = ['Zambia', 'Österreich', 'Oman'].map((albumName) => factory.album({ albumName }));
    const places = albums.map((album) => inCountry(album, album.albumName));

    const german = groupAlbumsByPlace(albums, places, { order: SortOrder.Asc, locale: 'de', labels });
    const swedish = groupAlbumsByPlace(albums, places, { order: SortOrder.Asc, locale: 'sv', labels });

    expect(german.map(({ name }) => name)).toEqual(['Oman', 'Österreich', 'Zambia']);
    expect(swedish.map(({ name }) => name)).toEqual(['Oman', 'Zambia', 'Österreich']);
  });

  it.each([SortOrder.Asc, SortOrder.Desc])(
    'keeps several places and no location after the countries in %s order',
    (order) => {
      const trip = factory.album({ albumName: 'Trip' });
      const scans = factory.album({ albumName: 'Scans' });
      const zurich = factory.album({ albumName: 'Zurich' });
      const athens = factory.album({ albumName: 'Athens' });

      const groups = group(
        [scans, trip, zurich, athens],
        [inSeveralPlaces(trip), inCountry(zurich, 'Switzerland'), inCountry(athens, 'Greece')],
        order,
      );

      expect(summarize(groups.slice(2))).toEqual([
        { id: severalPlacesGroupId, name: 'several_places', albums: ['Trip'] },
        { id: noLocationGroupId, name: 'no_location', albums: ['Scans'] },
      ]);
      expect(groups.slice(0, 2).map(({ name }) => name)).toEqual(
        order === SortOrder.Asc ? ['Greece', 'Switzerland'] : ['Switzerland', 'Greece'],
      );
    },
  );

  it('treats an album missing from the places as having no location', () => {
    const known = factory.album({ albumName: 'Known' });
    const missing = factory.album({ albumName: 'Missing' });

    const groups = group([missing, known], [inCountry(known, 'Japan')]);

    expect(summarize(groups)).toEqual([
      { id: getCountryGroupId('Japan'), name: 'Japan', albums: ['Known'] },
      { id: noLocationGroupId, name: 'no_location', albums: ['Missing'] },
    ]);
  });

  it('treats an album with a country count of zero as having no location', () => {
    const album = factory.album({ albumName: 'Empty' });

    const groups = group([album], [{ albumId: album.id, country: null, countryCount: 0 }]);

    expect(summarize(groups)).toEqual([{ id: noLocationGroupId, name: 'no_location', albums: ['Empty'] }]);
  });

  it('puts every album in no location when there are no places', () => {
    const albums = [factory.album({ albumName: 'First' }), factory.album({ albumName: 'Second' })];

    expect(summarize(group(albums, []))).toEqual([
      { id: noLocationGroupId, name: 'no_location', albums: ['First', 'Second'] },
    ]);
  });

  it('leaves out groups without albums', () => {
    const album = factory.album({ albumName: 'Kyoto' });

    const groups = group([album], [inCountry(album, 'Japan')]);

    expect(groups.map(({ id }) => id)).toEqual([getCountryGroupId('Japan')]);
  });

  it('returns no groups when there are no albums', () => {
    expect(group([], [])).toEqual([]);
  });

  it('ignores places of albums that are not listed', () => {
    const listed = factory.album({ albumName: 'Listed' });
    const filteredOut = factory.album({ albumName: 'Filtered out' });

    const groups = group([listed], [inCountry(listed, 'Peru'), inCountry(filteredOut, 'Chile')]);

    expect(groups.map(({ name }) => name)).toEqual(['Peru']);
  });

  it('keeps a country named like a reserved group apart from that group', () => {
    const odd = factory.album({ albumName: 'Odd' });
    const scans = factory.album({ albumName: 'Scans' });

    const groups = group([odd, scans], [inCountry(odd, noLocationGroupId)]);

    expect(new Set(groups.map(({ id }) => id)).size).toBe(2);
  });
});

describe('getDisplayedAlbumGroupOption', () => {
  it('shows the albums without groups until the places are known', () => {
    expect(getDisplayedAlbumGroupOption(AlbumGroupBy.Place, undefined)).toBe(AlbumGroupBy.None);
  });

  it('groups by place once the places are known, even when there are none', () => {
    expect(getDisplayedAlbumGroupOption(AlbumGroupBy.Place, [])).toBe(AlbumGroupBy.Place);
  });

  it.each([AlbumGroupBy.None, AlbumGroupBy.Year, AlbumGroupBy.Owner])(
    'leaves the %s grouping alone when the places are unknown',
    (option) => {
      expect(getDisplayedAlbumGroupOption(option, undefined)).toBe(option);
    },
  );
});
