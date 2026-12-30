import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  InternalServerErrorException,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Render,
  Req,
  Res,
  UnprocessableEntityException,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ScopeType } from '../prisma/generated/client';
import { Permission } from '../authorization/decorators/permissions-access.decorator';
import { ActorEndpointPermissionScope } from '../authorization/decorators/actor-endpoint-permission-scope.decorator';
import { createHalaqaDto } from './dto/create-halaqa.dto';
import { FilteredAttendanceDto } from './dto/filter-attendance.dto';
import { FilteredAttendanceSummaryDto } from './dto/filter-attendance-summary.dto';
import { HalaqaAttendanceDto } from './dto/halaqa-attendance.dto';
import { dayLabel } from '../registrations/helpers/registration-view';
import { attendanceSummaryView } from './helpers/attendance-summary-view';
import { isInTerm, isMeetingDay, today } from './helpers/session-day';
import { HalaqasService } from './halaqas.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CreateHalaqaErrorFilter } from './filters/create-halaqa-error.filter';
import { HALAQA_WEEK_DAYS } from './halaqa-week-days';
import { Prisma } from '../prisma/generated/client';
import { AuthorizationService } from '../authorization/authorization.service';
import { EditHalaqaErrorFilter } from './filters/edit-halaqa-error.filter';

@Controller('halaqas')
export class HalaqasController {
  constructor(
    private readonly halaqasService: HalaqasService,
    private readonly authorizationService: AuthorizationService,
  ) {}

  @Get()
  @Permission({ permission_resource: 'halaqas', permission_action: 'read' })
  @Render('halaqas/my-halaqas')
  async showMyHalaqas(@CurrentUser() actor: { id: string }) {
    const halaqas = await this.halaqasService.getMyHalaqas(actor.id);
    return {
      halaqas: halaqas.map((halaqa) => ({
        ...halaqa,
        meetingDays: this.meetingDaysView(halaqa.meetingDays),
      })),
      title: 'حلقاتي',
      activeNav: 'halaqas',
      sectionTitle: 'حلقاتي',
    };
  }

  @Get('new')
  @Permission({ permission_resource: 'halaqas', permission_action: 'create' })
  @Render('halaqas/create-halaqa')
  async showCreateHalaqaForm(
    @Query('termId') termId: string,
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    this.assertCenterWideScope(scope);
    const term = await this.halaqasService.getActiveTerm(termId);
    return {
      termId: term.termId,
      days: HALAQA_WEEK_DAYS.map((label) => ({
        label,
        startTime: '',
        endTime: '',
      })),
    };
  }

  @Post('new')
  @Permission({ permission_resource: 'halaqas', permission_action: 'create' })
  @UseFilters(CreateHalaqaErrorFilter)
  async createNewHalaqa(
    @Body() dto: createHalaqaDto,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    this.assertCenterWideScope(scope);
    const halaqa = await this.halaqasService.createHalaqa(dto, actor.id);
    const location = `/terms/${halaqa.termId}`;
    if (request.get('HX-Request') === 'true') {
      response.setHeader('HX-Redirect', location).status(204).send();
      return;
    }
    response.redirect(303, location);
  }

  @Get(':id/edit')
  @Permission({ permission_resource: 'halaqas', permission_action: 'update' })
  @Render('halaqas/edit')
  async showEditHalaqa(
    @Param(
      'id',
      new ParseUUIDPipe({
        exceptionFactory: () => new NotFoundException('الحلقة غير موجودة'),
      }),
    )
    id: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    this.assertCenterWideScope(scope);
    const [halaqa, terms] = await Promise.all([
      this.halaqasService.getHalaqa(id, actor.id, scope),
      this.halaqasService.getActiveTerms(),
    ]);
    if (halaqa.archivedAt) throw new NotFoundException('الحلقة مؤرشفة');
    return {
      halaqa: {
        ...halaqa,
        meetingDays: this.meetingDaysForm(halaqa.meetingDays),
      },
      terms,
      title: `تعديل ${halaqa.name}`,
      activeNav: 'terms',
      sectionTitle: 'تعديل الحلقة',
    };
  }

  @Post(':id/edit')
  @Permission({ permission_resource: 'halaqas', permission_action: 'update' })
  @UseFilters(EditHalaqaErrorFilter)
  async updateHalaqa(
    @Param(
      'id',
      new ParseUUIDPipe({
        exceptionFactory: () => new NotFoundException('الحلقة غير موجودة'),
      }),
    )
    id: string,
    @Body() dto: createHalaqaDto,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    this.assertCenterWideScope(scope);
    await this.halaqasService.updateHalaqa(id, dto, actor.id);
    const location = `/halaqas/${id}`;
    if (request.get('HX-Request') === 'true') {
      response.setHeader('HX-Redirect', location).status(204).send();
      return;
    }
    response.redirect(303, location);
  }

  @Get(':id')
  @Permission({ permission_resource: 'halaqas', permission_action: 'read' })
  @Render('halaqas/detail')
  async showHalaqa(
    @Param(
      'id',
      new ParseUUIDPipe({
        exceptionFactory: () => new NotFoundException('الحلقة غير موجودة'),
      }),
    )
    id: string,
    @ActorEndpointPermissionScope() scope: ScopeType,
    @CurrentUser() actor: { id: string },
  ) {
    const { enrollments, ...halaqa } = await this.halaqasService.getHalaqa(
      id,
      actor.id,
      scope,
    );
    const archived = !!halaqa.archivedAt;
    if (archived) await this.assertCanViewArchived(actor.id);
    const canEdit =
      !archived &&
      (await this.authorizationService.hasPermission(
        actor.id,
        'halaqas',
        'update',
        ScopeType.CENTER_WIDE,
      ));
    const canViewStudents = await this.permitsInHalaqa(
      actor.id,
      id,
      'enrollments:read',
    );
    return {
      halaqa: {
        ...halaqa,
        meetingDays: this.meetingDaysView(halaqa.meetingDays),
      },
      canViewStudents,
      canOpenStudent: await this.permitsInHalaqa(
        actor.id,
        id,
        'students:read',
        archived,
      ),
      students: canViewStudents
        ? enrollments.map(({ student, enrolledAt }) => ({
            ...student,
            enrolledLabel: dayLabel(enrolledAt),
          }))
        : [],
      title: halaqa.name,
      archived,
      activeNav: archived
        ? 'archive'
        : scope === ScopeType.CENTER_WIDE
          ? 'terms'
          : 'halaqas',
      sectionTitle: halaqa.name,
      canEdit,
      canViewAttendance: await this.permitsAttendance(actor.id, id, 'read'),
      canPlaceStudent:
        !archived &&
        (await this.permitsInHalaqa(actor.id, id, 'enrollments:create')),
      lastSessionDate: archived
        ? await this.halaqasService.getLastSessionDate(id)
        : null,
    };
  }

  @Get(':id/attendance')
  @Permission({
    permission_resource: 'halaqa_attendance',
    permission_action: 'read',
  })
  @Render('halaqas/attendance')
  async showAttendance(
    @Param(
      'id',
      new ParseUUIDPipe({
        exceptionFactory: () => new NotFoundException('الحلقة غير موجودة'),
      }),
    )
    id: string,
    @Query() filterDto: FilteredAttendanceDto,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() request: Request,
  ) {
    const date = filterDto.date ?? today();
    const halaqa = await this.halaqasService.getAttendance(
      id,
      actor.id,
      scope,
      date,
    );
    const archived = !!halaqa.archivedAt;
    if (archived) await this.assertCanViewArchived(actor.id);
    const isSaved = halaqa.enrollments.some(
      (enrollment) => enrollment.halaqaAttendances.length,
    );
    const meetsOnDate = isMeetingDay(halaqa.meetingDays, date);
    const isFuture = date > today();
    const isOutsideTerm = !isInTerm(halaqa.term, date);
    return {
      halaqa: {
        ...halaqa,
        meetingDays: this.meetingDaysView(halaqa.meetingDays),
      },
      date,
      today: today(),
      requestSent: request.query.requestSent === '1',
      isSaved,
      meetsOnDate,
      isFuture,
      isOutsideTerm,
      canTake:
        !archived &&
        !isSaved &&
        meetsOnDate &&
        !isFuture &&
        !isOutsideTerm &&
        (await this.permitsAttendance(actor.id, id, 'create')),
      canEdit:
        !archived &&
        isSaved &&
        (await this.permitsAttendance(actor.id, id, 'update')),
      title: `حضور ${halaqa.name}`,
      archived,
      activeNav: archived
        ? 'archive'
        : scope === ScopeType.CENTER_WIDE
          ? 'terms'
          : 'halaqas',
      sectionTitle: `${halaqa.name} · الحضور`,
    };
  }

  @Get(':id/attendance/summary')
  @Permission({
    permission_resource: 'halaqa_attendance',
    permission_action: 'read',
  })
  @Render('halaqas/attendance-summary')
  async showAttendanceSummary(
    @Param(
      'id',
      new ParseUUIDPipe({
        exceptionFactory: () => new NotFoundException('الحلقة غير موجودة'),
      }),
    )
    id: string,
    @Query() filterDto: FilteredAttendanceSummaryDto,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() request: Request,
  ) {
    // Shares the attendance read permission, which a delegate needs to send it.
    if (request.session.delegateId)
      throw new ForbiddenException('ملخص الحضور غير متاح للمساعد');
    const to = filterDto.to ?? today();
    // From the first day of the same month.
    const from = filterDto.from ?? `${to.slice(0, 8)}01`;
    if (from > to)
      throw new UnprocessableEntityException(
        'تاريخ البداية يجب أن يكون قبل تاريخ النهاية',
      );
    const halaqa = await this.halaqasService.getAttendanceSummary(
      id,
      actor.id,
      scope,
      from,
      to,
    );
    const archived = !!halaqa.archivedAt;
    if (archived) await this.assertCanViewArchived(actor.id);
    return {
      halaqa: { id: halaqa.id, name: halaqa.name },
      ...attendanceSummaryView(halaqa.enrollments),
      from,
      to,
      title: `ملخص حضور ${halaqa.name}`,
      archived,
      activeNav: archived
        ? 'archive'
        : scope === ScopeType.CENTER_WIDE
          ? 'terms'
          : 'halaqas',
      sectionTitle: `${halaqa.name} · ملخص الحضور`,
    };
  }

  @Post(':id/attendance')
  @Permission({
    permission_resource: 'halaqa_attendance',
    permission_action: 'create',
  })
  async takeAttendance(
    @Param(
      'id',
      new ParseUUIDPipe({
        exceptionFactory: () => new NotFoundException('الحلقة غير موجودة'),
      }),
    )
    id: string,
    @Body() dto: HalaqaAttendanceDto,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Res() response: Response,
  ) {
    await this.halaqasService.takeAttendance(id, actor.id, scope, dto);
    response.redirect(303, `/halaqas/${id}/attendance?date=${dto.date}`);
  }

  @Post(':id/attendance/edit')
  @Permission({
    permission_resource: 'halaqa_attendance',
    permission_action: 'update',
  })
  async updateAttendance(
    @Param(
      'id',
      new ParseUUIDPipe({
        exceptionFactory: () => new NotFoundException('الحلقة غير موجودة'),
      }),
    )
    id: string,
    @Body() dto: HalaqaAttendanceDto,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Res() response: Response,
  ) {
    await this.halaqasService.updateAttendance(id, actor.id, scope, dto);
    response.redirect(303, `/halaqas/${id}/attendance?date=${dto.date}`);
  }

  private async assertCanViewArchived(actorId: string) {
    const canViewArchive = await this.authorizationService.hasPermission(
      actorId,
      'archive',
      'read',
      ScopeType.CENTER_WIDE,
    );
    if (!canViewArchive) throw new NotFoundException('الحلقة غير موجودة');
  }

  private async permitsAttendance(actorId: string, id: string, action: string) {
    return (
      (await this.authorizationService.hasPermission(
        actorId,
        'halaqa_attendance',
        action,
        ScopeType.CENTER_WIDE,
      )) ||
      ((await this.authorizationService.hasPermission(
        actorId,
        'halaqa_attendance',
        action,
        ScopeType.ASSIGNED_CLASS,
      )) &&
        (await this.halaqasService.isAssigned(actorId, id))) ||
      (await this.halaqasService.isDelegated(actorId, id, action))
    );
  }

  private async permitsInHalaqa(
    actorId: string,
    id: string,
    permission: string,
    centerOnly = false,
  ) {
    const permissionKeys =
      await this.authorizationService.getPermissionKeys(actorId);
    return (
      permissionKeys.has(`${permission}:CENTER_WIDE`) ||
      (!centerOnly &&
        permissionKeys.has(`${permission}:ASSIGNED_CLASS`) &&
        (await this.halaqasService.isAssigned(actorId, id)))
    );
  }

  private assertCenterWideScope(scope: ScopeType) {
    if (scope !== ScopeType.CENTER_WIDE) {
      throw new ForbiddenException('يتطلب هذا الإجراء صلاحية على مستوى المركز');
    }
  }

  private meetingDaysForm(value: Prisma.JsonValue) {
    const days = this.meetingDaysView(value);
    return HALAQA_WEEK_DAYS.map((label) => ({
      label,
      startTime: days.find((day) => day.label === label)?.startTime ?? '',
      endTime: days.find((day) => day.label === label)?.endTime ?? '',
    }));
  }

  private meetingDaysView(value: Prisma.JsonValue) {
    const startTimes =
      typeof value === 'object' && value !== null && !Array.isArray(value)
        ? value.startTime
        : undefined;
    const endTimes =
      typeof value === 'object' && value !== null && !Array.isArray(value)
        ? value.endTime
        : undefined;
    if (
      !this.isStringArray(startTimes) ||
      !this.isStringArray(endTimes) ||
      startTimes.length !== HALAQA_WEEK_DAYS.length ||
      endTimes.length !== HALAQA_WEEK_DAYS.length
    ) {
      throw new InternalServerErrorException('مواعيد الحلقة المخزنة غير صالحة');
    }

    return HALAQA_WEEK_DAYS.flatMap((label, index) => {
      const startTime = startTimes[index];
      const endTime = endTimes[index];
      return startTime && endTime ? [{ label, startTime, endTime }] : [];
    });
  }

  private isStringArray(
    value: Prisma.JsonValue | undefined,
  ): value is string[] {
    return (
      Array.isArray(value) && value.every((item) => typeof item === 'string')
    );
  }
}
