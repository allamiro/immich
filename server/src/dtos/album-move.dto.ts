import { createZodDto } from '@immich/nestjs-standard-schema/zod';
import z from 'zod';

export class AlbumMoveAssetsDto extends createZodDto({
  targetAlbumId: z.uuidv4().describe('Target album ID'),
  assetIds: z.array(z.uuidv4()).describe('Asset IDs'),
}) {}

export class AlbumMoveFromTimelineDto extends createZodDto({
  assetIds: z.array(z.uuidv4()).describe('Asset IDs'),
}) {}
