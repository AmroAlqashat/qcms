import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Redirect,
  Render,
} from '@nestjs/common';
import { AuthorizationService } from '../authorization/authorization.service';
import { ActorEndpointPermissionScope } from '../authorization/decorators/actor-endpoint-permission-scope.decorator';
import { Permission } from '../authorization/decorators/permissions-access.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { HalaqasService } from '../halaqas/halaqas.service';
import { RegistrationStatus, ScopeType } from '../prisma/generated/client';
import { FilteredRegistrationsDto } from './dto/filter-registrations.dto';
import { RejectRegistrationDto } from './dto/reject-registration.dto';
import {
  birthDateLabel,
  dayLabel,
  nationalityLabel,
} from './helpers/registration-view';
import { RegistrationsService } from './registrations.service';

@Controller('registrations')
export class RegistrationsController {
  constructor(
    private readonly registrationsService: RegistrationsService,
    private readonly halaqasService: HalaqasService,
    private readonly authorizationService: AuthorizationService,
  ) {}

  @Get()
  @Permission({
    permission_resource: 'term_registrations',
    permission_action: 'read',
  })
  @Render('registrations/list')
  async showRegistrations(
    @Query() filterDto: FilteredRegistrationsDto,
    @CurrentUser() actor: { id: string },
  ) {
    const { registrations, counts, pages } =
      await this.registrationsService.getRegistrations(filterDto);
    const { status, searchField = '', page = 1 } = filterDto;
    const link = (to: number) =>
      `/registrations?${new URLSearchParams({ status: status!, searchField, page: String(to) })}`;
    return {
      registrations: registrations.map(({ student, submittedAt, id }) => ({
        id,
        fullName: student.fullName,
        identity:
          student.studentNat.nationalId ?? student.studentNat.passportNumber,
        isReturning: student._count.enrollments > 0,
        hasNotes: !!student.specialCaseNotes,
        submittedLabel: dayLabel(submittedAt),
      })),
      tabs: [
        { status: RegistrationStatus.PENDING, label: 'بانتظار القرار' },
        { status: RegistrationStatus.APPROVED, label: 'مقبولة' },
        { status: RegistrationStatus.REJECTED, label: 'مرفوضة' },
      ].map((tab) => ({
        ...tab,
        count: counts[tab.status] ?? 0,
        isCurrent: tab.status === status,
      })),
      status,
      searchField,
      previous: page > 1 ? link(page - 1) : null,
      next: page < pages ? link(page + 1) : null,
      canPlace:
        status === RegistrationStatus.PENDING &&
        (await this.canPlace(actor.id)),
      title: 'طلبات التسجيل',
      activeNav: 'registrations',
      sectionTitle: 'طلبات التسجيل',
    };
  }

  @Get('pending')
  @Permission({
    permission_resource: 'enrollments',
    permission_action: 'create',
  })
  @Render('registrations/pending')
  async showPendingStudents() {
    const pending = await this.registrationsService.getPendingStudents();
    return {
      pending: pending.map(({ id, submittedAt, student }) => ({
        id,
        fullName: student.fullName,
        school: student.school,
        birthDateLabel: birthDateLabel(student.dateOfBirth),
        submittedLabel: dayLabel(submittedAt),
      })),
      title: 'طلاب بانتظار التوزيع',
      activeNav: 'registrations',
      sectionTitle: 'طلبات التسجيل',
    };
  }

  @Get('place/:id')
  @Permission({
    permission_resource: 'enrollments',
    permission_action: 'create',
  })
  @Render('registrations/place-dialog')
  async showPlaceDialog(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    return {
      student: await this.registrationsService.getPendingStudent(id),
      halaqas: await this.halaqasService.getHalaqaOptions(actor.id, scope),
      activeNav: 'registrations',
      sectionTitle: 'طلبات التسجيل',
    };
  }

  @Get('place-in-halaqa/:halaqaId')
  @Permission({
    permission_resource: 'enrollments',
    permission_action: 'create',
  })
  @Render('registrations/place-in-halaqa-dialog')
  async showPlaceInHalaqaDialog(
    @Param('halaqaId', ParseUUIDPipe) halaqaId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    const [halaqas, pending] = await Promise.all([
      this.halaqasService.getHalaqaOptions(actor.id, scope),
      this.registrationsService.getPendingStudents(),
    ]);
    const halaqa = halaqas.find(({ id }) => id === halaqaId);
    if (!halaqa) throw new NotFoundException('الحلقة غير موجودة أو مؤرشفة');
    return {
      halaqa,
      pending: pending.map(({ student }) => ({
        id: student.id,
        fullName: student.fullName,
        birthDateLabel: birthDateLabel(student.dateOfBirth),
      })),
      activeNav: 'halaqas',
      sectionTitle: halaqa.name,
    };
  }

  @Get('reject/:id')
  @Permission({
    permission_resource: 'term_registrations',
    permission_action: 'update',
  })
  @Render('registrations/reject-dialog')
  async showRejectDialog(@Param('id', ParseUUIDPipe) id: string) {
    return {
      registrationId: id,
      ...(await this.registrationsService.getRejectDialog(id)),
      activeNav: 'registrations',
      sectionTitle: 'طلبات التسجيل',
    };
  }

  @Get(':id')
  @Permission({
    permission_resource: 'term_registrations',
    permission_action: 'read',
  })
  @Render('registrations/detail')
  async showRegistration(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: { id: string },
  ) {
    const { student, submittedAt, decidedAt, sentGuardian, ...registration } =
      await this.registrationsService.getRegistration(id);
    const [sentPhone, ...sentName] = sentGuardian?.split(' · ').reverse() ?? [];
    const isPending = registration.status === RegistrationStatus.PENDING;
    return {
      registration,
      student: {
        ...student,
        birthDateLabel: birthDateLabel(student.dateOfBirth),
        nationalityLabel: nationalityLabel(student.studentNat.nationality),
        isReturning: student.enrollments.length > 0,
      },
      sentGuardian: sentGuardian && {
        fullName: sentName.reverse().join(' · '),
        primaryPhone: sentPhone,
      },
      submittedLabel: dayLabel(submittedAt),
      decidedLabel: decidedAt && dayLabel(decidedAt),
      canViewStudent: await this.authorizationService.hasPermission(
        actor.id,
        'students',
        'read',
        ScopeType.CENTER_WIDE,
      ),
      canPlace: isPending && (await this.canPlace(actor.id)),
      canReject:
        isPending &&
        (await this.authorizationService.hasPermission(
          actor.id,
          'term_registrations',
          'update',
          ScopeType.CENTER_WIDE,
        )),
      title: `طلب ${student.fullName}`,
      activeNav: 'registrations',
      sectionTitle: 'طلبات التسجيل',
    };
  }

  @Post('reject/:id')
  @Permission({
    permission_resource: 'term_registrations',
    permission_action: 'update',
  })
  @Redirect('/registrations', 303)
  async rejectRegistration(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectRegistrationDto,
    @CurrentUser() actor: { id: string },
  ) {
    await this.registrationsService.rejectRegistration(
      id,
      dto.rejectionReason,
      actor.id,
    );
  }

  private async canPlace(actorId: string) {
    const permissionKeys =
      await this.authorizationService.getPermissionKeys(actorId);
    return (
      permissionKeys.has('enrollments:create:CENTER_WIDE') ||
      permissionKeys.has('enrollments:create:ASSIGNED_CLASS')
    );
  }
}
