import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { DelegateOnboarding } from '../auth/decorators/route-access.decorator';
import { DelegatesService } from './delegates.service';
import { CompleteDelegateProfileDto } from './dto/complete-delegate-profile.dto';
import { DelegateProfileErrorFilter } from './filters/delegate-profile-error.filter';

@Controller('delegates')
export class DelegatesController {
  constructor(private readonly delegatesService: DelegatesService) {}

  @DelegateOnboarding()
  @Get('complete-profile')
  async showProfileForm(@Req() req: Request, @Res() res: Response) {
    res.setHeader('Cache-Control', 'no-store');

    const delegate = await this.delegatesService.getProfile(
      req.session.delegateId!,
    );
    if (delegate.name && delegate.phone)
      return res.redirect(303, `/halaqas/${delegate.halaqaId}`);

    return res.render('delegates/complete-profile-page', {
      title: 'استكمال البيانات',
      layout: 'auth',
    });
  }

  @DelegateOnboarding()
  @UseFilters(DelegateProfileErrorFilter)
  @Post('complete-profile')
  async completeProfile(
    @Req() req: Request,
    @Res() res: Response,
    @Body() dto: CompleteDelegateProfileDto,
  ) {
    res.setHeader('Cache-Control', 'no-store');

    const redirectPath = await this.delegatesService.completeProfile(
      req.session.delegateId!,
      dto,
    );

    if (req.get('HX-Request') === 'true') {
      res.setHeader('HX-Redirect', redirectPath);
      return res.status(204).send();
    }

    return res.redirect(303, redirectPath);
  }
}
