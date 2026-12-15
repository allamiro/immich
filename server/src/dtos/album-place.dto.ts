import { createZodDto } from '@immich/nestjs-standard-schema/zod';
import z from 'zod';

export class AlbumPlaceResponseDto extends createZodDto({
  albumId: z.uuidv4().describe('Album ID'),
  country: z
    .string()
    .nullable()
    .describe(
      'Country that holds more than half of the album assets that have a country. Null when no country holds more than half of them.',
    ),
  countryCount: z
    .int()
    .min(1)
    .describe(
      'Number of distinct countries among the album assets. An album without any asset that has a country is left out of the response.',
    ),
}) {}
