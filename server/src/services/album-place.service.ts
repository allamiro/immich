import { Injectable } from '@nestjs/common';
import { AlbumPlaceResponseDto } from 'src/dtos/album-place.dto.js';
import { AuthDto } from 'src/dtos/auth.dto.js';
import { BaseService } from 'src/services/base.service.js';

type CountryCount = { country: string; assetCount: number };

const getMajorityCountry = (countries: CountryCount[]) => {
  const locatedAssetCount = countries.reduce((total, { assetCount }) => total + assetCount, 0);
  const majority = countries.find(({ assetCount }) => assetCount * 2 > locatedAssetCount);
  return majority?.country ?? null;
};

@Injectable()
export class AlbumPlaceService extends BaseService {
  async getPlaces(auth: AuthDto): Promise<AlbumPlaceResponseDto[]> {
    const rows = await this.albumRepository.getCountryCounts(auth.user.id);
    const countriesByAlbum = Map.groupBy(rows, ({ albumId }) => albumId);

    return [...countriesByAlbum].map(([albumId, countries]) => ({
      albumId,
      country: getMajorityCountry(countries),
      countryCount: countries.length,
    }));
  }
}
