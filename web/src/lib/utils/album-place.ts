import { AlbumGroupBy, SortOrder } from '#lib/stores/preferences.store.ts';
import type { AlbumGroup } from '#lib/utils/album-utils.ts';
import type { AlbumPlaceResponseDto, AlbumResponseDto } from '@immich/sdk';

export const severalPlacesGroupId = 'several-places';
export const noLocationGroupId = 'no-location';
export const getCountryGroupId = (country: string) => `country:${country}`;

type AlbumPlaceGroupOptions = {
  order: SortOrder;
  locale?: string;
  labels: { severalPlaces: string; noLocation: string };
};

export const getDisplayedAlbumGroupOption = (selectedOption: string, places: AlbumPlaceResponseDto[] | undefined) =>
  selectedOption === AlbumGroupBy.Place && !places ? AlbumGroupBy.None : selectedOption;

export const groupAlbumsByPlace = (
  albums: AlbumResponseDto[],
  places: AlbumPlaceResponseDto[],
  { order, locale, labels }: AlbumPlaceGroupOptions,
): AlbumGroup[] => {
  const placeByAlbumId = new Map(places.map((place) => [place.albumId, place]));
  const albumsByCountry = new Map<string, AlbumResponseDto[]>();
  const albumsInSeveralPlaces: AlbumResponseDto[] = [];
  const albumsWithoutLocation: AlbumResponseDto[] = [];

  for (const album of albums) {
    const place = placeByAlbumId.get(album.id);
    if (!place || place.countryCount === 0) {
      albumsWithoutLocation.push(album);
    } else if (place.country === null) {
      albumsInSeveralPlaces.push(album);
    } else {
      albumsByCountry.set(place.country, [...(albumsByCountry.get(place.country) ?? []), album]);
    }
  }

  const sortSign = order === SortOrder.Desc ? -1 : 1;
  const countryGroups = [...albumsByCountry]
    .sort(([countryA], [countryB]) => countryA.localeCompare(countryB, locale) * sortSign)
    .map(([country, albums]) => ({ id: getCountryGroupId(country), name: country, albums }));

  return [
    ...countryGroups,
    { id: severalPlacesGroupId, name: labels.severalPlaces, albums: albumsInSeveralPlaces },
    { id: noLocationGroupId, name: labels.noLocation, albums: albumsWithoutLocation },
  ].filter(({ albums }) => albums.length > 0);
};
