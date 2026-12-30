import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthenticatedOnly } from './auth/decorators/route-access.decorator';
import { CurrentUser } from './common/decorators/current-user.decorator';
import { DelegatesService } from './delegates/delegates.service';

@Controller()
export class AppController {
  constructor(private readonly delegatesService: DelegatesService) {}

  @Get()
  @AuthenticatedOnly()
  async goHome(
    @Req() req: Request,
    @CurrentUser() user: { id: string },
    @Res() res: Response,
  ) {
    if (req.session.delegateId)
      return res.redirect(
        303,
        await this.delegatesService.getHomePath(req.session.delegateId),
      );

    return res.redirect(303, `/staff/${user.id}`);
  }
}
