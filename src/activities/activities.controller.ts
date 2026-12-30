import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Render,
  Req,
  Res,
  Scope,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ActivitiesService } from './activities.service';
import { Permission } from '../authorization/decorators/permissions-access.decorator';
import { AuthorizationService } from '../authorization/authorization.service';
import { ScopeType } from '../prisma/generated/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ActorEndpointPermissionScope } from '../authorization/decorators/actor-endpoint-permission-scope.decorator';
import { CreateActivityDto } from './dto/create-activity.dto';
import { CreateActivityErrorFilter } from './filters/create-activity-error.filter';
import { StudentFormErrorFilter } from '../students/filters/student-form-error.filter';
import {
  ActivityAttendanceDto,
  RegisterActivityDto,
  RegisterGuestDto,
  ReturningGuestDto,
} from './dto/activity-roster.dto';
import { activityView, isActivityDay } from './helpers/activity-view';
import { isRegistrationOpen } from './helpers/registration';

@Controller('activities')
export class ActivitiesController {
  constructor(
    private readonly activitiesService: ActivitiesService,
    private readonly authorizationService: AuthorizationService,
  ) {}

  @Post('register-a-halaqa-in-an-activity/:activityId/:halaqaId')
  @Permission({
    permission_action: 'create',
    permission_resource: 'activity_participants',
  })
  async registerHalaqaInActivity(
    @Param('activityId') activitId: string,
    @Param('halaqaId') halaqaId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    await this.activitiesService.registerHalaqa(
      activitId,
      halaqaId,
      actor.id,
      scope,
    );
  }

  @Get()
  @Permission({
    permission_resource: 'activities',
    permission_action: 'read',
  })
  @Render('activities/activities-list')
  async showActivitiesPage(
    @CurrentUser() user: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    const userScope =
      this.activitiesService.assertCenterWideOrAssignedClassScope(scope);
    const activities = await this.activitiesService.getActivities(
      user.id,
      userScope,
    );

    return {
      activities: activities.map(activityView),
      actorScope: userScope,
      title: 'الأنشطة',
      activeNav: 'activities',
      sectionTitle: 'الأنشطة',
      permissions: {
        canCreateActivity: await this.authorizationService.hasPermission(
          user.id,
          'activities',
          'create',
          ScopeType.CENTER_WIDE,
        ),
      },
    };
  }

  @Get('new')
  @Permission({
    permission_resource: 'activities',
    permission_action: 'create',
  })
  @Render('activities/create-activity')
  async showNewActivityDialog(
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    this.activitiesService.assertCenterWideScope(scope);

    return {
      activeNav: 'activities',
      sectionTitle: 'إنشاء نشاط',
      level: 'CENTER_WIDE',
      formAction: '/activities',
      forms: await this.activitiesService.getFormOptions(),
      halaqas: await this.activitiesService.getActiveHalaqas(),
    };
  }

  @Post()
  @Permission({
    permission_resource: 'activities',
    permission_action: 'create',
  })
  @UseFilters(CreateActivityErrorFilter)
  async createActivity(
    @CurrentUser() actor: { id: string },
    @Body() createActivityDto: CreateActivityDto,
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    this.activitiesService.assertCenterWideScope(scope);

    await this.activitiesService.saveActivity(createActivityDto, actor.id);

    if (request.get('HX-Request') === 'true') {
      response.setHeader('HX-Redirect', '/activities').status(204).send();
      return;
    }

    response.redirect(303, '/activities');
  }

  @Get(':id')
  @Permission({ permission_resource: 'activities', permission_action: 'read' })
  @Render('activities/detail')
  async detail(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() req: Request,
  ) {
    const activity = await this.activitiesService.getActivityData(
      actor.id,
      id,
      scope,
    );
    const archived = !!activity.archivedAt;
    if (archived) await this.assertCanViewArchived(actor.id);
    const permits = async (action: string) =>
      (await this.authorizationService.hasPermission(
        actor.id,
        'activity_participants',
        action,
        ScopeType.CENTER_WIDE,
      )) ||
      ((await this.authorizationService.hasPermission(
        actor.id,
        'activity_participants',
        action,
        ScopeType.ASSIGNED_CLASS,
      )) &&
        (await this.activitiesService.isAssigned(actor.id, id))) ||
      (await this.activitiesService.isDelegated(actor.id, id, action));
    const canUpdateParticipants = await permits('update');
    const canViewAnswers = await permits('read');
    return {
      canRegister: !archived && (await permits('create')),
      canAttend:
        !archived && isActivityDay(activity.date) && canUpdateParticipants,
      // Taking attendance needs the names; the answers need their own permission.
      canViewParticipants: canViewAnswers || canUpdateParticipants,
      canViewAnswers,
      canRemoveParticipants: !archived && (await permits('delete')),
      requestSent: req.query.requestSent === '1',
      registrationOpen: !archived && isRegistrationOpen(activity),
      // Full link to share (WhatsApp...): the address the staff member used
      // to open the app, so it also works from a phone on the LAN.
      applyUrl: `${req.protocol}://${req.get('host')}/applications/activities/${activity.id}`,
      closeDateLabel: activity.formClosesAt
        ? new Intl.DateTimeFormat('ar-JO-u-nu-latn', {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: 'Asia/Amman',
          }).format(activity.formClosesAt)
        : null,
      activity: {
        ...activityView(activity),
        // {} = the form has no fields to answer.
        participants: activity.participants.map(
          ({ formAnswers, ...participant }) => ({
            ...participant,
            hasAnswers: Object.keys(formAnswers ?? {}).length > 0,
          }),
        ),
      },
      archived,
      activeNav: archived ? 'archive' : 'activities',
      sectionTitle: activity.name,
      canEdit:
        !archived &&
        (await this.authorizationService.hasPermission(
          actor.id,
          'activities',
          'update',
          ScopeType.CENTER_WIDE,
        )),
    };
  }
  @Get(':id/edit')
  @Permission({
    permission_resource: 'activities',
    permission_action: 'update',
  })
  @Render('activities/create-activity')
  async edit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    this.activitiesService.assertCenterWideScope(scope);
    const a = await this.activitiesService.getActivityData(actor.id, id, scope);
    if (a.archivedAt) throw new NotFoundException('النشاط مؤرشف');
    const local = (d: Date) =>
      new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Amman',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
        .format(d)
        .replace(' ', 'T');
    const [date, time] = local(a.date).split('T');
    return {
      ...a,
      formAction: '/activities/' + id + '/edit',
      date,
      time,
      closeDate: a.formClosesAt ? local(a.formClosesAt) : '',
      forms: await this.activitiesService.getFormOptions(),
      halaqas: (await this.activitiesService.getActiveHalaqas()).map(
        (halaqa) => ({
          ...halaqa,
          selected: a.halaqaActivities.some(
            ({ halaqaId }) => halaqaId === halaqa.id,
          ),
        }),
      ),
      // Once someone registered, the form can't change (see saveActivity).
      isFormLocked: a.participants.length > 0,
      sectionTitle: 'تعديل النشاط',
    };
  }
  @Post(':id/edit')
  @UseFilters(CreateActivityErrorFilter)
  @Permission({
    permission_resource: 'activities',
    permission_action: 'update',
  })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Body() dto: CreateActivityDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    this.activitiesService.assertCenterWideScope(scope);
    await this.activitiesService.saveActivity(dto, actor.id, id);
    const url = '/activities/' + id;
    if (req.get('HX-Request') === 'true')
      return res.set('HX-Redirect', url).status(204).send();
    return res.redirect(303, url);
  }
  @Get(':id/participants/:participantId/answers')
  @Permission({
    permission_resource: 'activity_participants',
    permission_action: 'read',
  })
  @Render('activities/participant-answers-dialog')
  async participantAnswers(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('participantId', ParseUUIDPipe) participantId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    const answers = await this.activitiesService.getParticipantAnswers(
      actor.id,
      id,
      participantId,
      scope,
    );
    if (answers.archived) await this.assertCanViewArchived(actor.id);
    return {
      ...answers,
      activityId: id,
      heading: `إجابات ${answers.name}`,
      sectionTitle: 'إجابات المشارك',
    };
  }

  @Get(':id/participants/:participantId/delete')
  @Permission({
    permission_resource: 'activity_participants',
    permission_action: 'delete',
  })
  @Render('activities/remove-participant-dialog')
  async showRemoveParticipantDialog(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('participantId', ParseUUIDPipe) participantId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    const { student, guest } =
      await this.activitiesService.getRemovableParticipant(
        id,
        participantId,
        actor.id,
        scope,
      );
    return {
      activityId: id,
      participantId,
      name: student?.fullName ?? guest?.fullName,
      activeNav: 'activities',
      sectionTitle: 'إزالة مشارك',
    };
  }

  @Post(':id/participants/:participantId/delete')
  @Permission({
    permission_resource: 'activity_participants',
    permission_action: 'delete',
  })
  @UseFilters(StudentFormErrorFilter)
  async removeParticipant(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('participantId', ParseUUIDPipe) participantId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.activitiesService.removeParticipant(
      id,
      participantId,
      actor.id,
      scope,
    );
    const url = '/activities/' + id;
    if (req.get('HX-Request') === 'true')
      return res.set('HX-Redirect', url).status(204).send();
    return res.redirect(303, url);
  }

  @Get('register/:id')
  @Permission({
    permission_resource: 'activity_participants',
    permission_action: 'create',
  })
  @Render('activities/register')
  async registerDialog(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    const options = await this.activitiesService.eligibleStudents(
      actor.id,
      id,
      scope,
    );
    return {
      ...options,
      activityId: id,
      guests: await this.activitiesService.previousGuests(actor.id, id, scope),
    };
  }
  @Post('register/:id')
  @Permission({
    permission_resource: 'activity_participants',
    permission_action: 'create',
  })
  async register(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Body() dto: RegisterActivityDto,
    @Res() res: Response,
  ) {
    await this.activitiesService.register(id, actor.id, scope, dto);
    res.redirect(303, '/activities/' + id);
  }
  @Post('register/:id/guest')
  @Permission({
    permission_resource: 'activity_participants',
    permission_action: 'create',
  })
  async registerGuest(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Body() dto: RegisterGuestDto,
    @Res() res: Response,
  ) {
    await this.activitiesService.registerGuest(id, actor.id, scope, dto);
    res.redirect(303, '/activities/' + id);
  }
  @Post('register/:id/guest/existing')
  @Permission({
    permission_resource: 'activity_participants',
    permission_action: 'create',
  })
  async registerReturningGuest(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Body() dto: ReturningGuestDto,
    @Res() res: Response,
  ) {
    await this.activitiesService.registerGuest(id, actor.id, scope, dto);
    res.redirect(303, '/activities/' + id);
  }
  @Post(':id/attendance')
  @Permission({
    permission_resource: 'activity_participants',
    permission_action: 'update',
  })
  async attendance(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Body() dto: ActivityAttendanceDto,
    @Res() res: Response,
  ) {
    await this.activitiesService.attendance(id, actor.id, scope, dto);
    res.redirect(303, '/activities/' + id);
  }

  private async assertCanViewArchived(actorId: string) {
    const canViewArchive = await this.authorizationService.hasPermission(
      actorId,
      'archive',
      'read',
      ScopeType.CENTER_WIDE,
    );
    if (!canViewArchive) throw new NotFoundException('النشاط غير موجود');
  }
}
