import { Body, Controller, Delete, HttpCode, HttpStatus, Param, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Endpoint, HistoryBuilder } from 'src/decorators.js';
import { AlbumMoveAssetsDto, AlbumMoveFromTimelineDto } from 'src/dtos/album-move.dto.js';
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

  @Delete(':id/if-empty')
  @Authenticated({ permission: Permission.AlbumDelete })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Endpoint({
    summary: 'Delete an album if it is empty',
    description:
      'Delete a specific album by its ID only when it holds no assets. The check and the deletion run in a single transaction that locks the album, so an asset added at the same time keeps the album. Responds with 409 Conflict when the album still holds assets.',
    history: new HistoryBuilder().added('v3'),
  })
  deleteAlbumIfEmpty(@Auth() auth: AuthDto, @Param() { id }: UUIDParamDto): Promise<void> {
    return this.service.deleteIfEmpty(auth, id);
  }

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

  @Put(':id/assets/move-from-timeline')
  @Authenticated({ permission: Permission.AlbumAssetCreate })
  @Endpoint({
    summary: 'Move timeline assets to an album',
    description:
      'Add multiple assets to a specific album by its ID and archive them, so they no longer show in the timeline, in a single transaction. Each asset is moved only when the user may add it to the album and update it. Requires the asset.update permission in addition to albumAsset.create.',
    history: new HistoryBuilder().added('v3'),
  })
  moveTimelineAssetsToAlbum(
    @Auth() auth: AuthDto,
    @Param() { id }: UUIDParamDto,
    @Body() dto: AlbumMoveFromTimelineDto,
  ): Promise<BulkIdResponseDto[]> {
    return this.service.moveTimelineAssets(auth, id, dto);
  }
}
