import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Render,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { DelegateOnboarding } from '../auth/decorators/route-access.decorator';
import { AuthorizationService } from '../authorization/authorization.service';
import { ActorEndpointPermissionScope } from '../authorization/decorators/actor-endpoint-permission-scope.decorator';
import { Permission } from '../authorization/decorators/permissions-access.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ScopeType } from '../prisma/generated/client';
import { DelegatesService } from './delegates.service';
import { CreateDelegateDto } from './dto/create-delegate.dto';
import { CreateDelegateErrorFilter } from './filters/create-delegate-error.filter';
import { dateTimeLabel, givableActionsView } from './helpers/delegate-view';
import { CompleteDelegateProfileDto } from './dto/complete-delegate-profile.dto';
import { DelegateProfileErrorFilter } from './filters/delegate-profile-error.filter';

@Controller('delegates')
export class DelegatesController {
  constructor(
    private readonly delegatesService: DelegatesService,
    private readonly authorizationService: AuthorizationService,
  ) {}

  @Get()
  @Permission({
    permission_resource: 'access_delegations',
    permission_action: 'read',
  })
  @Render('delegates/delegates-page')
  async showDelegatesPage(
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    const permissionKeys = await this.authorizationService.getPermissionKeys(
      actor.id,
    );
    const highestScope = (permission: string) =>
      [ScopeType.CENTER_WIDE, ScopeType.ASSIGNED_CLASS].find((scope) =>
        permissionKeys.has(`${permission}:${scope}`),
      );
    const requestsScope = highestScope('delegation_requests:read');
    const [delegates, requests] = await Promise.all([
      this.delegatesService.getDelegates(actor.id, scope),
      requestsScope
        ? this.delegatesService.getPendingRequests(actor.id, requestsScope)
        : Promise.resolve([]),
    ]);

    return {
      delegates: delegates.map(({ delegatePermissions, ...delegate }) => ({
        ...delegate,
        isActive: !!delegate.username && delegate.accessExpiresAt > new Date(),
        expiresLabel: dateTimeLabel(delegate.accessExpiresAt),
        targets: delegatePermissions.map(
          ({ activity, halaqa }) => activity?.name ?? halaqa?.name,
        ),
      })),
      requests: requests.map((request) => ({
        ...request,
        sentLabel: dateTimeLabel(request.createdAt),
      })),
      permissions: {
        canCreate: !!highestScope('access_delegations:create'),
        canCancel: !!highestScope('access_delegations:delete'),
        canViewRequests: !!requestsScope,
        canDecide: !!highestScope('delegation_requests:update'),
      },
      isCenterWide: scope === ScopeType.CENTER_WIDE,
      title: 'المساعدون',
      activeNav: 'delegates',
      sectionTitle: 'المساعدون',
    };
  }

  @Get('new')
  @Permission({
    permission_resource: 'access_delegations',
    permission_action: 'create',
  })
  @Render('delegates/create-dialog')
  async showCreateDialog(@CurrentUser() actor: { id: string }) {
    return {
      actions: givableActionsView(
        await this.delegatesService.getGivableActions(actor.id),
      ),
      activeNav: 'delegates',
      sectionTitle: 'المساعدون',
    };
  }

  @Post()
  @Permission({
    permission_resource: 'access_delegations',
    permission_action: 'create',
  })
  @UseFilters(CreateDelegateErrorFilter)
  async createDelegate(
    @CurrentUser() actor: { id: string },
    @Body() dto: CreateDelegateDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const { username, password, accessExpiresAt } =
      await this.delegatesService.createDelegate(actor.id, dto.targets);

    res.setHeader('Cache-Control', 'no-store');
    res.render('delegates/credentials-dialog', {
      username,
      password,
      signInUrl: `${req.protocol}://${req.get('host')}/auth/signIn`,
      expiresLabel: dateTimeLabel(accessExpiresAt),
      activeNav: 'delegates',
      sectionTitle: 'المساعدون',
    });
  }

  @Post(':id/cancel')
  @Permission({
    permission_resource: 'access_delegations',
    permission_action: 'delete',
  })
  async cancelDelegate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.delegatesService.cancelDelegate(id, actor.id, scope);
    this.backToDelegates(req, res);
  }

  @Post('requests/:id/accept')
  @Permission({
    permission_resource: 'delegation_requests',
    permission_action: 'update',
  })
  async acceptRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.delegatesService.acceptRequest(id, actor.id, scope);
    this.backToDelegates(req, res);
  }

  @Post('requests/:id/reject')
  @Permission({
    permission_resource: 'delegation_requests',
    permission_action: 'update',
  })
  async rejectRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.delegatesService.rejectRequest(id, actor.id, scope);
    this.backToDelegates(req, res);
  }

  @DelegateOnboarding()
  @Get('complete-profile')
  async showProfileForm(@Req() req: Request, @Res() res: Response) {
    res.setHeader('Cache-Control', 'no-store');

    const delegate = await this.delegatesService.getProfile(
      req.session.delegateId!,
    );
    if (delegate.name && delegate.phone)
      return res.redirect(
        303,
        await this.delegatesService.getHomePath(req.session.delegateId!),
      );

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

  private backToDelegates(req: Request, res: Response) {
    if (req.get('HX-Request') === 'true') {
      res.setHeader('HX-Redirect', '/delegates').status(204).send();
      return;
    }
    res.redirect(303, '/delegates');
  }
}
