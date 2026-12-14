import { Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Endpoint, HistoryBuilder } from 'src/decorators.js';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { ApiTag, Permission } from 'src/enum.js';
import { Auth, Authenticated } from 'src/middleware/auth.guard.js';
import { StackRawJpegService } from 'src/services/stack-raw-jpeg.service.js';

@ApiTags(ApiTag.Stacks)
@Controller('stacks')
export class StackRawJpegController {
  constructor(private service: StackRawJpegService) {}

  @Post('raw-jpeg')
  @Authenticated({ permission: Permission.StackCreate })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Endpoint({
    summary: 'Stack RAW and JPEG pairs',
    description:
      "Queue a background job that stacks the authenticated user's uploaded RAW and JPEG or HEIC files of the same photo, with the JPEG or HEIC file as the primary asset. A pair has the same file name without extension, the same camera when both files record one, and local capture times at most two seconds apart. Nothing is stacked when another file with the same name is within two seconds of either file. Pairs that were unstacked before are stacked again. Files of external libraries and assets that are already in a stack, trashed or in the locked folder are left alone, so existing stacks never change.",
    history: new HistoryBuilder().added('v4.0.0').beta('v4.0.0'),
  })
  stackRawJpegPairs(@Auth() auth: AuthDto): Promise<void> {
    return this.service.queueForUser(auth);
  }
}
