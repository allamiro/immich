import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { AlbumMoveAssetsDto } from 'src/dtos/album-move.dto.js';
import { BulkIdErrorReason, BulkIdResponseDto } from 'src/dtos/asset-ids.response.dto.js';
import { AuthDto } from 'src/dtos/auth.dto.js';
import { AssetVisibility, Permission } from 'src/enum.js';
import { Resource } from 'src/resource-paths.js';
import { BaseService } from 'src/services/base.service.js';
import { isGranted } from 'src/utils/access.js';
import { findOrFail } from 'src/utils/misc.js';

const getUserIds = (album: { albumUsers: { user: { id: string } }[] }) => album.albumUsers.map(({ user }) => user.id);

@Injectable()
export class AlbumMoveService extends BaseService {
  async moveAssets(auth: AuthDto, id: string, dto: AlbumMoveAssetsDto): Promise<BulkIdResponseDto[]> {
    const { targetAlbumId, assetIds } = dto;
    if (id === targetAlbumId) {
      throw new BadRequestException('Cannot move assets to the same album');
    }

    if (auth.apiKey && !isGranted({ requested: [Permission.AlbumAssetCreate], current: auth.apiKey.permissions })) {
      throw new ForbiddenException(`Missing required permission: ${Permission.AlbumAssetCreate}`);
    }

    await this.requireAccess({ auth, permission: Permission.AlbumAssetDelete, ids: [id] });
    await this.requireAccess({ auth, permission: Permission.AlbumAssetCreate, ids: [targetAlbumId] });

    const sourceAlbum = await this.findOrFail(id, auth.user.id);
    const targetAlbum = await this.findOrFail(targetAlbumId, auth.user.id);

    const canAlwaysRemove = await this.checkAccess({ auth, permission: Permission.AlbumDelete, ids: [id] });
    const sourceAssetIds = await this.albumRepository.getAssetIds(id, assetIds);
    const targetAssetIds = await this.albumRepository.getAssetIds(targetAlbumId, [...sourceAssetIds]);
    const shareableAssetIds = await this.checkAccess({ auth, permission: Permission.AssetShare, ids: sourceAssetIds });
    const sourceAssets = await this.assetRepository.getByIds([...sourceAssetIds]);
    const lockedAssetIds = new Set(
      sourceAssets.filter(({ visibility }) => visibility === AssetVisibility.Locked).map(({ id }) => id),
    );

    const results: BulkIdResponseDto[] = [];
    for (const assetId of assetIds) {
      const hasAsset = sourceAssetIds.has(assetId);
      if (!hasAsset) {
        results.push({ id: assetId, success: false, error: BulkIdErrorReason.NOT_FOUND });
        continue;
      }

      const hasAccess =
        !lockedAssetIds.has(assetId) &&
        (shareableAssetIds.has(assetId) || (canAlwaysRemove.has(id) && targetAssetIds.has(assetId)));
      if (!hasAccess) {
        results.push({ id: assetId, success: false, error: BulkIdErrorReason.NO_PERMISSION });
        continue;
      }

      sourceAssetIds.delete(assetId);
      results.push({ id: assetId, success: true });
    }

    const movedIds = results.filter(({ success }) => success).map(({ id }) => id);
    if (movedIds.length === 0) {
      return results;
    }

    await this.albumRepository.moveAssetIds(id, targetAlbumId, movedIds);

    const firstNewAssetId = movedIds.find((assetId) => !targetAssetIds.has(assetId));
    if (firstNewAssetId) {
      await this.albumRepository.update(
        targetAlbumId,
        {
          id: targetAlbumId,
          updatedAt: new Date(),
          albumThumbnailAssetId: targetAlbum.albumThumbnailAssetId ?? firstNewAssetId,
        },
        auth.user.id,
      );

      const userIds = getUserIds(targetAlbum);
      this.resourceRepository.send({ userIds, changed: [Resource.album({ id: targetAlbumId })] });
      const recipientIds = userIds.filter((userId) => userId !== auth.user.id);
      await this.eventRepository.emit('AlbumUpdate', { id: targetAlbumId, userIds, recipientIds });
    }

    if (sourceAlbum.albumThumbnailAssetId && movedIds.includes(sourceAlbum.albumThumbnailAssetId)) {
      await this.albumRepository.updateThumbnails();
    }

    const sourceUserIds = getUserIds(sourceAlbum);
    this.resourceRepository.send({ userIds: sourceUserIds, changed: [Resource.album({ id })] });
    await this.eventRepository.emit('AlbumUpdate', { id, userIds: sourceUserIds, recipientIds: [] });

    return results;
  }

  private findOrFail(id: string, authUserId: string) {
    return findOrFail(() => this.albumRepository.getById(id, authUserId), 'Album');
  }
}
