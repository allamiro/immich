import { Body, Controller, Param, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Endpoint, HistoryBuilder } from 'src/decorators.js';
import { AlbumMoveAssetsDto } from 'src/dtos/album-move.dto.js';
import { BulkIdResponseDto } from 'src/dtos/asset-ids.response.dto.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { ApiTag, Permission } from 'src/enum.js';
import { Auth, Authenticated } from 'src/middleware/auth.guard.js';
import { AlbumMoveService } from 'src/services/album-move.service.js';
import { UUIDParamDto } from 'src/validation.js';

@ApiTags(ApiTag.Albums)
@Controller('albums')
export class AlbumMoveController {
  constructor(private service: AlbumMoveService) {}

  @Put(':id/assets/move')
  @Authenticated({ permission: Permission.AlbumAssetDelete })
  @Endpoint({
    summary: 'Move assets to another album',
    description:
      'Move multiple assets from a specific album by its ID to another album. The assets are added to the target album and removed from the source album in a single transaction. Requires the albumAsset.create permission in addition to albumAsset.delete.',
    history: new HistoryBuilder().added('v3'),
  })
  moveAssetsToAlbum(
    @Auth() auth: AuthDto,
    @Param() { id }: UUIDParamDto,
    @Body() dto: AlbumMoveAssetsDto,
  ): Promise<BulkIdResponseDto[]> {
    return this.service.moveAssets(auth, id, dto);
  }
}
