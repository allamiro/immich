import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Endpoint, HistoryBuilder } from 'src/decorators.js';
import { AlbumPlaceResponseDto } from 'src/dtos/album-place.dto.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { ApiTag, Permission } from 'src/enum.js';
import { Auth, Authenticated } from 'src/middleware/auth.guard.js';
import { AlbumPlaceService } from 'src/services/album-place.service.js';

@ApiTags(ApiTag.Albums)
@Controller('albums')
export class AlbumPlaceController {
  constructor(private service: AlbumPlaceService) {}

  @Get('statistics/places')
  @Authenticated({ permission: Permission.AlbumRead })
  @Endpoint({
    summary: 'Retrieve album places',
    description:
      'Returns, for each album available to the authenticated user, the number of distinct countries its assets were taken in and the country that holds more than half of the assets that have a country. Trashed assets do not count. Albums without any asset that has a country are left out.',
    history: new HistoryBuilder().added('v3'),
  })
  getAlbumPlaces(@Auth() auth: AuthDto): Promise<AlbumPlaceResponseDto[]> {
    return this.service.getPlaces(auth);
  }
}
