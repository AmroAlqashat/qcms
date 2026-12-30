import type { StaffMembers } from '../prisma/generated/client';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import {
  ConfirmEmailChangeDto,
  RequestEmailChangeDto,
} from './dto/change-email.dto';
import { AccountSecurityErrorFilter } from './helpers/filters/account-security-error.filter';
import { accountSecurityView } from './helpers/account-security-view';
import {
  regenerateSession,
  saveSession,
} from '../auth/helpers/sessions.helpers';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  HttpStatus,
  Logger,
  Param,
  Post,
  Query,
  Render,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { InviteStaffDto } from './dto/invite-staff.dto';
import { StaffService } from './staff.service';
import { wantsHtml } from '../common/wants-html';
import { staffShell } from './helpers/staff-shell';
import { EditStaffErrorFilter } from './helpers/filters/edit-staff-error.filter';
import { InviteStaffErrorFilter } from './helpers/filters/invite-staff-error.filter';
import { FilteredStaffDto } from './dto/filter-staff.dto';
import { EditStaffDto } from './dto/edit-staff.dto';
import {
  formatStaffDate,
  formatStaffPhone,
  formatStaffStatus,
} from './helpers/staff-profile-formatters';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { EditPermissionsDto } from './dto/edit-permissions.dto';
import { UpdateStaffHalaqasDto } from './dto/update-staff-halaqas.dto';
import { ChangeMyPasswordDto } from './dto/change-my-password.dto';
import { ForgotPasswordEmailDto } from './dto/forgot-password-email.dto';
import { Public } from '../auth/decorators/route-access.decorator';
import { Permission } from '../authorization/decorators/permissions-access.decorator';
import { ActorEndpointPermissionScope } from '../authorization/decorators/actor-endpoint-permission-scope.decorator';
import { ScopeType } from '../prisma/generated/client';
import { AuthorizationService } from '../authorization/authorization.service';
import { UpdateStaffActivitiesDto } from './dto/update-staff-activity.dto';

@Controller('staff')
export class StaffController {
  private readonly logger = new Logger(StaffController.name);

  constructor(
    private readonly staffService: StaffService,
    private readonly authorizationService: AuthorizationService,
  ) {}

  @Get()
  @Permission({
    permission_action: 'read',
    permission_resource: 'staff_members',
  })
  @Render('staff/staff-page')
  async showStaffPage(
    @Query() filterDto: FilteredStaffDto,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
  ) {
    const [staffList, filterOptions] = await Promise.all([
      this.staffService.showFilteredStaff(
        filterDto,
        actor.id,
        actorEndpointPermissionScope,
      ),
      actorEndpointPermissionScope === ScopeType.CENTER_WIDE
        ? this.staffService.showStaffFilterOptions(
            filterDto.halaqa,
            filterDto.role,
          )
        : Promise.resolve({ classes: [], templates: [] }),
    ]);
    const permissions = await this.staffHeaderPermissions(actor.id);
    return {
      staffList,
      filters: filterDto,
      filterOptions,
      permissions,
      pendingCount: permissions.canViewInvitations
        ? await this.staffService.countPendingStaff()
        : 0,
      activeNav: 'staff',
    };
  }

  @Get('invitations')
  @Permission({
    permission_action: 'read',
    permission_resource: 'staff_invitations',
  })
  @Render('staff/pending-invitations-page')
  async showStaffInvitationPage(
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
    @CurrentUser() user: { id: string },
  ) {
    const invitations = await this.staffService.showPendingStaff(
      actorEndpointPermissionScope,
    );

    const canCancel: boolean = await this.authorizationService.hasPermission(
      user.id,
      'staff_invitations',
      'delete',
      ScopeType.CENTER_WIDE,
    );
    return {
      invitations: invitations.map((invite) => ({
        ...invite,
        canCancel,
      })),
      permissions: await this.staffHeaderPermissions(user.id),
      pendingCount: invitations.length,
      activeNav: 'staff',
    };
  }

  // The staff page header (shared by both tabs) needs these to show the
  // invite button and the invitations tab.
  private async staffHeaderPermissions(actorId: string) {
    const [canInvite, canViewInvitations] = await Promise.all([
      this.authorizationService.hasPermission(
        actorId,
        'staff_members',
        'create',
        ScopeType.CENTER_WIDE,
      ),
      this.authorizationService.hasPermission(
        actorId,
        'staff_invitations',
        'read',
        ScopeType.CENTER_WIDE,
      ),
    ]);
    return { canInvite, canViewInvitations };
  }
  @Post('invitations/cancel/:id')
  @Permission({
    permission_action: 'delete',
    permission_resource: 'staff_invitations',
  })
  async cancelPendingInvitation(
    @Param('id') staffId: string,
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
    @Res() response: Response,
  ) {
    await this.staffService.cancelPendingInvitation(
      staffId,
      actorEndpointPermissionScope,
    );

    // HTMX deletes the row (hx-swap="delete") and swaps this new count into
    // the tab out of band (hx-swap-oob).
    return response.render('partials/staff/pending-count', {
      layout: false,
      pendingCount: await this.staffService.countPendingStaff(),
      oob: true,
    });
  }

  @Get('edit/permissions/:id')
  @Permission({
    permission_action: 'read',
    permission_resource: 'direct_permission_grants',
  })
  @Render('partials/staff/permissions-dialog')
  async showPermissionsDialog(
    @Param('id') staffId: string,
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
    @CurrentUser() user: { id: string },
  ) {
    this.staffService.assertNotOwnPermissions(user.id, staffId);
    await this.staffService.assertStaffManageable(staffId);
    // GET: load the available choices and the staff member's active selections.
    // The partial uses selected/selectedScope to reopen the saved state.
    const [roles, permissions] = await Promise.all([
      this.staffService.getRoleOptionsForStaff(
        staffId,
        actorEndpointPermissionScope,
        user.id,
      ),
      this.staffService.getPermissionOptionsForStaff(
        staffId,
        actorEndpointPermissionScope,
        user.id,
      ),
    ]);

    return {
      roles,
      ...permissions,
      staffId,
      canSavePermissions: await this.authorizationService.hasPermission(
        user.id,
        'direct_permission_grants',
        'update',
        ScopeType.CENTER_WIDE,
      ),
    };
  }

  @Post('edit/permissions/:id')
  @Permission({
    permission_action: 'update',
    permission_resource: 'direct_permission_grants',
  })
  // The global ValidationPipe transforms and validates the submitted DTO
  // before this handler passes the target staff ID and acting user's ID onward.
  async editPermissions(
    @Param('id') staffId: string,
    @Body() editPermissionsDto: EditPermissionsDto,
    @CurrentUser() user: { id: string },
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    await this.staffService.editPermissions(
      staffId,
      editPermissionsDto,
      user.id,
      actorEndpointPermissionScope,
    );

    // Respond only after the transaction succeeds. HX-Redirect navigates the
    // full page instead of swapping the profile HTML into the permissions dialog.
    const location = `/staff/${encodeURIComponent(staffId)}`;
    if (request.get('HX-Request') === 'true') {
      response.setHeader('HX-Redirect', location).status(204).end();
      return;
    }
    // API callers receive JSON; ordinary form submissions use a GET redirect.
    if (!wantsHtml(request)) {
      response.json({ success: true });
      return;
    }
    response.redirect(303, location);
  }

  @Get('edit/:id')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_members',
  })
  @Render('staff/staff-edit-profile-page')
  async showEditStaffForm(
    @Param('id') staffId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
  ) {
    const staff = await this.staffService.showStaffEditPage(
      staffId,
      actor.id,
      actorEndpointPermissionScope,
    );

    return {
      staff: {
        ...staff,
        isActor: staff.id === actor.id,
        initial: staff.fullName?.trim().charAt(0) ?? '',
        dateOfBirthValue: staff.dateOfBirth?.toISOString().slice(0, 10) ?? '',
        permissions: {
          canChangeStatus:
            actorEndpointPermissionScope === ScopeType.CENTER_WIDE &&
            !staff.isSuperAdmin,
        },
      },
    };
  }

  @Post('edit/:id')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_members',
  })
  @UseFilters(EditStaffErrorFilter)
  async editStaff(
    @Param('id') id: string,
    @Body() editStaffDto: EditStaffDto,
    @Req() request: Request,
    @Res() response: Response,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
  ) {
    await this.staffService.editStaff(
      id,
      editStaffDto,
      actor.id,
      actorEndpointPermissionScope,
    );

    const location = `/staff/${encodeURIComponent(id)}`;

    if (!wantsHtml(request)) {
      response.json({ success: true });
      return;
    }

    if (request.get('HX-Request') === 'true') {
      response.setHeader('HX-Redirect', location).status(204).end();
      return;
    }

    response.redirect(303, location);
  }

  @Get('invite')
  @Permission({
    permission_action: 'create',
    permission_resource: 'staff_members',
  })
  @Render('staff/staff-invitation-dialog')
  showInviteForm() {
    return staffShell({
      title: 'دعوة موظف',
      form: {},
    });
  }
  @Post('invite')
  @Permission({
    permission_action: 'create',
    permission_resource: 'staff_members',
  })
  @UseFilters(InviteStaffErrorFilter)
  async inviteStaff(
    @Body() inviteStaffDto: InviteStaffDto,
    @Req() request: Request,
    @Res() response: Response,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
  ) {
    response.setHeader('Cache-Control', 'no-store');

    const result = await this.staffService.inviteStaff(
      inviteStaffDto,
      actor.id,
      actorEndpointPermissionScope,
    );

    if (!wantsHtml(request)) {
      response.json(result);
      return;
    }

    response.render(
      'partials/staff/credentials-dialog',
      staffShell({
        title: 'تم إنشاء الحساب',
        // TODO: compute from the permissions service once the cancel route exists
        permissions: { canCancelInvitation: false },
        ...result,
      }),
    );
  }

  @Get('generate-new-password/:id')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_members',
  })
  async showGeneratePasswordConfirmation(
    @Param('id') id: string,
    @CurrentUser() actor: { id: string },
    @Req() request: Request,
    @Res() response: Response,
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
  ) {
    this.staffService.assertActorEndpointCenterWideScope(
      actorEndpointPermissionScope,
    );
    const staff = await this.staffService.showStaffProfile(
      actor.id,
      id,
      actorEndpointPermissionScope,
    );
    const permissions = await this.getProfileUpdatePermissions(actor.id, staff);
    if (!permissions.canGeneratePassword) {
      throw new ForbiddenException('لا يمكنك إنشاء كلمة مرور لهذا الحساب');
    }
    response.setHeader('Cache-Control', 'no-store');
    return response.render('partials/staff/confirm-generate-password-dialog', {
      staff: { id: staff.id, fullName: staff.fullName },
      layout: request.get('HX-Request') === 'true' ? false : 'main',
    });
  }

  @Post('generate-new-password/:id')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_members',
  })
  async generatePassword(
    @Param('id') id: string,
    @CurrentUser() actor: { id: string },
    @Req() request: Request,
    @Res() response: Response,
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const temporaryPassword = await this.staffService.generatePassword(
      id,
      actor.id,
      actorEndpointPermissionScope,
    );
    const staff = await this.staffService.showStaffProfile(
      actor.id,
      id,
      actorEndpointPermissionScope,
    );
    const profile = {
      staff: {
        ...staff,
        initial: staff.fullName?.trim().charAt(0) ?? '',
        dateOfBirthLabel: formatStaffDate(staff.dateOfBirth),
        nationalIdLabel: staff.nationalId,
        phoneLabel: formatStaffPhone(staff.phone),
        statusLabel: formatStaffStatus(staff.status, staff.isDeleted),
        isActor: id === actor.id,
      },
      assignments: {
        classes: staff.classAssignments.map(({ halaqa }) => halaqa),
        activities: staff.activityAssignments.map(({ activity }) => activity),
        templates: staff.roleGrants.map(({ role }) => role),
        directGrants: staff.directGrants,
      },
      permissions: {
        ...(await this.getProfileUpdatePermissions(actor.id, staff)),
        canManagePermissions:
          (await this.authorizationService.hasPermission(
            actor.id,
            'direct_permission_grants',
            'read',
            ScopeType.CENTER_WIDE,
          )) &&
          !staff.isDeleted &&
          !staff.isSuperAdmin &&
          staff.id !== actor.id,
        canDelete:
          (await this.authorizationService.hasPermission(
            actor.id,
            'staff_members',
            'delete',
            ScopeType.CENTER_WIDE,
          )) &&
          !staff.isDeleted &&
          !staff.isSuperAdmin,
      },
      effectivePermissionCount: staff.effectivePermissionCount,
      activeNav: 'staff',
    };

    response.render(
      'staff/admin-generates-password-page',
      staffShell({
        ...profile,
        title: 'إنشاء كلمة مرور',
        temporaryPassword,
        isHtmx: request.get('HX-Request') === 'true',
      }),
    );
  }

  @Get('reset-my-password')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_members',
  })
  async getChangePasswordPage(
    @CurrentUser() actor: { id: string },
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const staff = await this.staffService.getAccountSecurity(actor.id);
    return response.render(
      request.get('HX-Request') === 'true'
        ? 'partials/ui/otp-dialog'
        : 'staff/account-security-page',
      {
        ...accountSecurityView('password', staff.email),
        layout: request.get('HX-Request') === 'true' ? false : 'main',
      },
    );
  }

  @Get('change-email')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_members',
  })
  async getChangeEmailDialog(
    @CurrentUser() actor: { id: string },
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const staff = await this.staffService.getAccountSecurity(actor.id);
    return response.render(
      request.get('HX-Request') === 'true'
        ? 'partials/staff/change-email-dialog'
        : 'staff/account-security-page',
      {
        ...accountSecurityView('email', '', false),
        currentEmail: staff.email,
        layout: request.get('HX-Request') === 'true' ? false : 'main',
      },
    );
  }

  @Post('change-email/send-otp')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_members',
  })
  @UseFilters(AccountSecurityErrorFilter)
  async requestEmailChange(
    @CurrentUser() actor: { id: string },
    @Body() dto: RequestEmailChangeDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    await this.staffService.sendChangeEmailOtp(
      actor.id,
      dto,
      request.session.sessionVersion!,
    );
    return response.render(
      request.get('HX-Request') === 'true'
        ? 'partials/ui/otp-dialog'
        : 'staff/account-security-page',
      {
        ...accountSecurityView('email', dto.email, true, true),
        layout: request.get('HX-Request') === 'true' ? false : 'main',
      },
    );
  }

  @Post('change-email/resend-otp')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_members',
  })
  @UseFilters(AccountSecurityErrorFilter)
  async resendEmailChange(
    @CurrentUser() actor: { id: string },
    @Body() dto: ForgotPasswordEmailDto,
    @Req() request: Request,
  ) {
    await this.staffService.resendChangeEmailOtp(
      actor.id,
      dto.email,
      request.session.sessionVersion!,
    );
    return { message: 'تم إرسال رمز التحقق إلى البريد الجديد' };
  }

  @Post('change-email')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_members',
  })
  @UseFilters(AccountSecurityErrorFilter)
  async changeEmail(
    @CurrentUser() actor: { id: string },
    @Body() dto: ConfirmEmailChangeDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const version = await this.staffService.changeEmail(
      actor.id,
      dto,
      request.session.sessionVersion!,
    );
    await this.renewAccountSession(request, actor.id, version);
    return this.accountChanged(
      request,
      response,
      `/staff/${encodeURIComponent(actor.id)}`,
    );
  }

  @Public()
  @Get('forgot-my-password')
  getForgotPasswordPage(@Res() response: Response) {
    return response.render('staff/forgot-my-password-page', {
      title: 'نسيت كلمة المرور',
      layout: 'auth',
    });
  }

  @Public()
  @Post(['forgot-my-password/send-otp', 'forgot-my-password/resend-otp'])
  @UseFilters(AccountSecurityErrorFilter)
  async sendForgotPasswordOtp(
    @Body() dto: ForgotPasswordEmailDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    try {
      await this.staffService.sendForgotPasswordOtp(dto.email);
    } catch (error: unknown) {
      // The same answer for every email, so nobody learns who has an account.
      if (
        !(error instanceof HttpException) ||
        error.getStatus() !== Number(HttpStatus.TOO_MANY_REQUESTS)
      )
        this.logger.error(error);
    }
    const notice =
      'إذا كان البريد مرتبطًا بحساب نشط، فسيصلك رمز تحقق. انتظر دقيقة قبل إعادة الإرسال.';
    if (
      request.path.endsWith('/resend-otp') &&
      request.get('HX-Request') === 'true'
    )
      return response.json({ message: notice });
    return response.render(
      request.get('HX-Request') === 'true'
        ? 'partials/ui/otp-dialog'
        : 'staff/forgot-my-password-page',
      {
        ...accountSecurityView('forgot-password', dto.email, true, true),
        notice,
        resetStep: true,
        layout: request.get('HX-Request') === 'true' ? false : 'auth',
      },
    );
  }

  @Public()
  @Post('forgot-my-password/reset')
  @UseFilters(AccountSecurityErrorFilter)
  async resetForgottenPassword(
    @Body() dto: ForgotPasswordDto,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    await this.staffService.resetForgottenPassword(dto);
    // Recovery never creates an authenticated session, including in a logged-in tab.
    await regenerateSession(request);
    await saveSession(request);
    return this.accountChanged(
      request,
      response,
      '/auth/signIn?passwordReset=1',
    );
  }

  @Get(':id')
  @Permission({
    permission_action: 'read',
    permission_resource: 'staff_members',
  })
  @Render('staff/staff-profile-page')
  async showStaffProfile(
    @Param('id') id: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
  ) {
    const staff = await this.staffService.showStaffProfile(
      actor.id,
      id,
      actorEndpointPermissionScope,
    );
    const canAssignHalaqas =
      !staff.isSuperAdmin &&
      (await this.authorizationService.hasPermission(
        actor.id,
        'staff_class_assignments',
        'update',
        ScopeType.CENTER_WIDE,
      ));
    const halaqaAssignmentOptions = canAssignHalaqas
      ? await this.staffService.getStaffHalaqaAssignmentOptions(id)
      : [];

    const canAssignActivities =
      !staff.isSuperAdmin &&
      (await this.authorizationService.hasPermission(
        actor.id,
        'staff_activity_assignments',
        'update',
        ScopeType.CENTER_WIDE,
      ));
    const activityAssignmentOptions = canAssignActivities
      ? await this.staffService.getStaffActivityAssignmentOptions(id)
      : [];

    return {
      staff: {
        ...staff,
        initial: staff.fullName?.trim().charAt(0) ?? '',
        dateOfBirthLabel: formatStaffDate(staff.dateOfBirth),
        nationalIdLabel: staff.nationalId,
        phoneLabel: formatStaffPhone(staff.phone),
        statusLabel: formatStaffStatus(staff.status, staff.isDeleted),
        isActor: id === actor.id,
      },
      assignments: {
        classes: staff.classAssignments.map(({ halaqa }) => halaqa),
        activities: staff.activityAssignments.map(({ activity }) => activity),
        templates: staff.roleGrants.map(({ role }) => role),
        directGrants: staff.directGrants,
      },
      permissions: {
        ...(await this.getProfileUpdatePermissions(actor.id, staff)),
        canManagePermissions:
          (await this.authorizationService.hasPermission(
            actor.id,
            'direct_permission_grants',
            'read',
            ScopeType.CENTER_WIDE,
          )) &&
          !staff.isDeleted &&
          !staff.isSuperAdmin &&
          staff.id !== actor.id,
        canDelete:
          (await this.authorizationService.hasPermission(
            actor.id,
            'staff_members',
            'delete',
            ScopeType.CENTER_WIDE,
          )) &&
          !staff.isDeleted &&
          !staff.isSuperAdmin,
        canAssignHalaqas,
        canAssignActivities,
      },
      halaqaAssignmentOptions,
      activityAssignmentOptions,
      effectivePermissionCount: staff.effectivePermissionCount,
      activeNav: id === actor.id ? 'profile' : 'staff',
    };
  }

  @Post(':id/halaqas')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_class_assignments',
  })
  async updateStaffHalaqaAssignments(
    @Param('id') id: string,
    @Body() dto: UpdateStaffHalaqasDto,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    await this.staffService.updateStaffHalaqaAssignments(
      id,
      dto.halaqaIds ?? [],
      actor.id,
      actorEndpointPermissionScope,
    );
    const location = `/staff/${id}`;
    if (request.get('HX-Request') === 'true') {
      return response.setHeader('HX-Redirect', location).status(204).end();
    }
    return response.redirect(303, location);
  }

  @Post(':id/activities')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_activity_assignments',
  })
  async updateStaffActivityAssignments(
    @Param('id') id: string,
    @Body() dto: UpdateStaffActivitiesDto,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    await this.staffService.updateStaffActivityAssignments(
      id,
      dto.activityIds ?? [],
      actor.id,
      actorEndpointPermissionScope,
    );
    const location = `/staff/${id}`;
    if (request.get('HX-Request') === 'true') {
      return response.setHeader('HX-Redirect', location).status(204).end();
    }
    return response.redirect(303, location);
  }

  @Get('deactivate/:id')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_members',
  })
  @Render('staff/staff-deactivate-page')
  async showDeactivateStaffDialog(
    @Param('id') staffId: string,
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
  ) {
    this.staffService.assertActorEndpointCenterWideScope(
      actorEndpointPermissionScope,
    );
    await this.staffService.assertStaffManageable(staffId);
    return {
      staff: { id: staffId },
    };
  }
  @Post('deactivate/:id')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_members',
  })
  @Render('staff/staff-page')
  async deactivateStaff(
    @Param('id') staffId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    await this.staffService.deactivateStaff(
      staffId,
      actor.id,
      actorEndpointPermissionScope,
    );
    const location = '/staff';

    if (!wantsHtml(request)) {
      response.json({ success: true });
      return;
    }

    if (request.get('HX-Request') === 'true') {
      response.setHeader('HX-Redirect', location).status(204).end();
      return;
    }

    response.redirect(303, location);
  }

  @Get('delete/:id')
  @Permission({
    permission_action: 'delete',
    permission_resource: 'staff_members',
  })
  @Render('staff/staff-delete-page')
  async showDeleteStaffDialog(
    @Param('id') staffId: string,
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
  ) {
    this.staffService.assertActorEndpointCenterWideScope(
      actorEndpointPermissionScope,
    );
    await this.staffService.assertStaffManageable(staffId);
    return {
      staff: { id: staffId },
    };
  }
  @Post('delete/:id')
  @Permission({
    permission_action: 'delete',
    permission_resource: 'staff_members',
  })
  @Render('staff/staff-page')
  async deleteStaff(
    @Param('id') staffId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    await this.staffService.deleteStaff(
      staffId,
      actor.id,
      actorEndpointPermissionScope,
    );
    const location = '/staff';

    if (!wantsHtml(request)) {
      response.json({ success: true });
      return;
    }

    if (request.get('HX-Request') === 'true') {
      response.setHeader('HX-Redirect', location).status(204).end();
      return;
    }

    response.redirect(303, location);
    return;
  }

  @Get('activate/:id')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_members',
  })
  @Render('staff/staff-activate-page')
  showactivateStaffDialog(
    @Param('id') staffId: string,
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
  ) {
    this.staffService.assertActorEndpointCenterWideScope(
      actorEndpointPermissionScope,
    );
    return {
      staff: { id: staffId },
    };
  }
  @Post('activate/:id')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_members',
  })
  @Render('staff/staff-page')
  async activateStaff(
    @Param('id') staffId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() actorEndpointPermissionScope: ScopeType,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    await this.staffService.activateStaff(
      staffId,
      actor.id,
      actorEndpointPermissionScope,
    );
    const location = '/staff';

    if (!wantsHtml(request)) {
      response.json({ success: true });
      return;
    }

    if (request.get('HX-Request') === 'true') {
      response.setHeader('HX-Redirect', location).status(204).end();
      return;
    }

    response.redirect(303, location);
    return;
  }

  @Post('reset-my-password/send-otp')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_members',
  })
  @UseFilters(AccountSecurityErrorFilter)
  async sendChangePasswordOtp(
    @CurrentUser() actor: { id: string },
    @Req() request: Request,
  ) {
    await this.staffService.sendChangePasswordOtp(
      actor.id,
      request.session.sessionVersion!,
    );
    return { message: 'تم إرسال رمز التحقق' };
  }

  @Post('reset-my-password')
  @Permission({
    permission_action: 'update',
    permission_resource: 'staff_members',
  })
  @UseFilters(AccountSecurityErrorFilter)
  async changeMyPassword(
    @Body() dto: ChangeMyPasswordDto,
    @CurrentUser() actor: { id: string },
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const version = await this.staffService.changeMyPassword(
      dto,
      actor.id,
      request.session.sessionVersion!,
    );
    await this.renewAccountSession(request, actor.id, version);
    return this.accountChanged(
      request,
      response,
      `/staff/${encodeURIComponent(actor.id)}`,
    );
  }

  private async renewAccountSession(
    request: Request,
    staffId: string,
    sessionVersion: number,
  ) {
    await regenerateSession(request);
    request.session.staffId = staffId;
    request.session.sessionVersion = sessionVersion;
    request.session.loggedInAt = Date.now();
    await saveSession(request);
  }

  private accountChanged(
    request: Request,
    response: Response,
    location: string,
  ) {
    if (request.get('HX-Request') === 'true')
      return response.setHeader('HX-Redirect', location).status(204).end();
    if (!wantsHtml(request)) return response.json({ success: true });
    return response.redirect(303, location);
  }

  private async getProfileUpdatePermissions(
    actorId: string,
    staff: Pick<StaffMembers, 'id' | 'status' | 'isDeleted' | 'isSuperAdmin'>,
  ) {
    const canUpdateCenterWide = await this.authorizationService.hasPermission(
      actorId,
      'staff_members',
      'update',
      ScopeType.CENTER_WIDE,
    );
    const canUpdateOwnAccount =
      !canUpdateCenterWide &&
      actorId === staff.id &&
      (await this.authorizationService.hasPermission(
        actorId,
        'staff_members',
        'update',
        ScopeType.OWN_ACCOUNT,
      ));

    const canUpdateOwnProfile =
      actorId === staff.id &&
      !staff.isDeleted &&
      staff.status === 'ACTIVE' &&
      (canUpdateCenterWide || canUpdateOwnAccount);

    return {
      canChangeOwnEmail: canUpdateOwnProfile,
      canChangeOwnPassword: canUpdateOwnProfile,
      canEditStaff:
        !staff.isDeleted &&
        staff.status !== 'PENDING' &&
        (!staff.isSuperAdmin || actorId === staff.id) &&
        (canUpdateCenterWide || canUpdateOwnAccount),
      canGeneratePassword:
        canUpdateCenterWide &&
        actorId !== staff.id &&
        !staff.isDeleted &&
        !staff.isSuperAdmin,
      canChangeStatus:
        canUpdateCenterWide &&
        actorId !== staff.id &&
        !staff.isDeleted &&
        !staff.isSuperAdmin &&
        (staff.status === 'ACTIVE' || staff.status === 'INACTIVE'),
    };
  }
}
