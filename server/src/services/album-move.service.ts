import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { ASSET_VISIBILITY_DEPENDENT_PATHS } from 'src/constants.js';
import { AlbumMoveAssetsDto, AlbumMoveFromTimelineDto } from 'src/dtos/album-move.dto.js';
import { BulkIdErrorReason, BulkIdResponseDto } from 'src/dtos/asset-ids.response.dto.js';
import { mapAsset } from 'src/dtos/asset-response.dto.js';
import { AuthDto } from 'src/dtos/auth.dto.js';
import { AssetVisibility, Permission } from 'src/enum.js';
import { Resource } from 'src/resource-paths.js';
import { BaseService } from 'src/services/base.service.js';
import { isGranted } from 'src/utils/access.js';
import { findOrFail } from 'src/utils/misc.js';

const getUserIds = (album: { albumUsers: { user: { id: string } }[] }) => album.albumUsers.map(({ user }) => user.id);

const TIMELINE_MOVABLE_VISIBILITIES = new Set([AssetVisibility.Timeline, AssetVisibility.Archive]);

@Injectable()
export class AlbumMoveService extends BaseService {
  async deleteIfEmpty(auth: AuthDto, id: string): Promise<void> {
    await this.requireAccess({ auth, permission: Permission.AlbumDelete, ids: [id] });
    const album = await this.findOrFail(id, auth.user.id);

    const deleted = await this.albumRepository.deleteIfEmpty(id);
    if (!deleted) {
      throw new ConflictException('Album is not empty');
    }

    this.resourceRepository.send({
      userIds: getUserIds(album),
      changed: [Resource.albumStatistics()],
      deleted: [Resource.album({ id })],
    });
    for (const [userId, sharedLinks] of Map.groupBy(album.sharedLinks, ({ userId }) => userId)) {
      this.resourceRepository.send({
        userIds: [userId],
        deleted: sharedLinks.map((link) => Resource.sharedLink(link)),
      });
    }
  }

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

  async moveTimelineAssets(auth: AuthDto, id: string, dto: AlbumMoveFromTimelineDto): Promise<BulkIdResponseDto[]> {
    if (auth.apiKey && !isGranted({ requested: [Permission.AssetUpdate], current: auth.apiKey.permissions })) {
      throw new ForbiddenException(`Missing required permission: ${Permission.AssetUpdate}`);
    }

    await this.requireAccess({ auth, permission: Permission.AlbumAssetCreate, ids: [id] });
    const album = await this.findOrFail(id, auth.user.id);

    const { assetIds } = dto;
    const shareableAssetIds = await this.checkAccess({ auth, permission: Permission.AssetShare, ids: assetIds });
    const updatableAssetIds = await this.checkAccess({ auth, permission: Permission.AssetUpdate, ids: assetIds });
    const assets = await this.assetRepository.getByIds(assetIds);
    const visibleAssets = new Map(
      assets
        .filter((asset) => asset.ownerId === auth.user.id || shareableAssetIds.has(asset.id))
        .map((asset) => [asset.id, asset]),
    );

    const results: BulkIdResponseDto[] = [];
    const seenAssetIds = new Set<string>();
    for (const assetId of assetIds) {
      if (seenAssetIds.has(assetId)) {
        results.push({ id: assetId, success: false, error: BulkIdErrorReason.DUPLICATE });
        continue;
      }
      seenAssetIds.add(assetId);

      const asset = visibleAssets.get(assetId);
      if (!asset || asset.deletedAt) {
        results.push({ id: assetId, success: false, error: BulkIdErrorReason.NOT_FOUND });
        continue;
      }

      const canMove =
        shareableAssetIds.has(assetId) &&
        updatableAssetIds.has(assetId) &&
        TIMELINE_MOVABLE_VISIBILITIES.has(asset.visibility);
      if (!canMove) {
        results.push({ id: assetId, success: false, error: BulkIdErrorReason.NO_PERMISSION });
        continue;
      }

      results.push({ id: assetId, success: true });
    }

    const movedIds = results.filter(({ success }) => success).map(({ id }) => id);
    if (movedIds.length === 0) {
      return results;
    }

    const albumAssetIds = await this.albumRepository.getAssetIds(id, movedIds);
    await this.albumRepository.addAssetIdsAndArchive(id, movedIds);

    const firstNewAssetId = movedIds.find((assetId) => !albumAssetIds.has(assetId));
    if (firstNewAssetId) {
      await this.albumRepository.update(
        id,
        {
          id,
          updatedAt: new Date(),
          albumThumbnailAssetId: album.albumThumbnailAssetId ?? firstNewAssetId,
        },
        auth.user.id,
      );

      const userIds = getUserIds(album);
      this.resourceRepository.send({ userIds, changed: [Resource.album({ id })] });
      const recipientIds = userIds.filter((userId) => userId !== auth.user.id);
      await this.eventRepository.emit('AlbumUpdate', { id, userIds, recipientIds });
    }

    this.resourceRepository.send({
      userIds: [auth.user.id],
      changed: [Resource.assets(), ...ASSET_VISIBILITY_DEPENDENT_PATHS],
    });

    for (const asset of await this.assetRepository.getByIds(movedIds)) {
      this.websocketRepository.clientSend('on_asset_update', auth.user.id, mapAsset(asset, { auth }));
    }

    return results;
  }

  private findOrFail(id: string, authUserId: string) {
    return findOrFail(() => this.albumRepository.getById(id, authUserId), 'Album');
  }
}
