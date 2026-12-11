import { createZodDto } from 'nestjs-zod';
import z from 'zod';

const AlbumMoveAssetsSchema = z
  .object({
    targetAlbumId: z.uuidv4().describe('Target album ID'),
    assetIds: z.array(z.uuidv4()).describe('Asset IDs'),
  })
  .meta({ id: 'AlbumMoveAssetsDto' });

const AlbumMoveFromTimelineSchema = z
  .object({
    assetIds: z.array(z.uuidv4()).describe('Asset IDs'),
  })
  .meta({ id: 'AlbumMoveFromTimelineDto' });

export class AlbumMoveAssetsDto extends createZodDto(AlbumMoveAssetsSchema) {}
export class AlbumMoveFromTimelineDto extends createZodDto(AlbumMoveFromTimelineSchema) {}
