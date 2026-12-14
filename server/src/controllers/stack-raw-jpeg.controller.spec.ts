import request from 'supertest';
import { StackRawJpegController } from 'src/controllers/stack-raw-jpeg.controller.js';
import { StackController } from 'src/controllers/stack.controller.js';
import { Permission } from 'src/enum.js';
import { StackRawJpegService } from 'src/services/stack-raw-jpeg.service.js';
import { StackService } from 'src/services/stack.service.js';
import { factory } from 'test/small.factory.js';
import { ControllerContext, controllerSetup, mockBaseService } from 'test/utils.js';

describe(StackRawJpegController.name, () => {
  let ctx: ControllerContext;
  const service = mockBaseService(StackRawJpegService);
  const stackService = mockBaseService(StackService);

  beforeAll(async () => {
    ctx = await controllerSetup(
      [StackController, StackRawJpegController],
      [
        { provide: StackService, useValue: stackService },
        { provide: StackRawJpegService, useValue: service },
      ],
    );
    return () => ctx.close();
  });

  beforeEach(() => {
    service.resetAllMocks();
    stackService.resetAllMocks();
    ctx.reset();
  });

  describe('POST /stacks/raw-jpeg', () => {
    it('should require the stack create permission', async () => {
      await request(ctx.getHttpServer()).post('/stacks/raw-jpeg').send();

      expect(ctx.authenticate).toHaveBeenCalledWith(
        expect.objectContaining({ metadata: expect.objectContaining({ permission: Permission.StackCreate }) }),
      );
    });

    it('should queue the job for the authenticated user', async () => {
      const auth = factory.auth();
      ctx.authenticate.mockResolvedValue(auth);

      const { status } = await request(ctx.getHttpServer()).post('/stacks/raw-jpeg').send();

      expect(status).toBe(204);
      expect(service.queueForUser).toHaveBeenCalledWith(auth);
      expect(stackService.create).not.toHaveBeenCalled();
    });
  });
});
