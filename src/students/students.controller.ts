import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Redirect,
  Render,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthorizationService } from '../authorization/authorization.service';
import { COUNTRIES } from '../common/countries';
import { HalaqasService } from '../halaqas/halaqas.service';
import {
  birthDateLabel,
  dayLabel,
  nationalityLabel,
} from '../registrations/helpers/registration-view';
import { StudentFormErrorFilter } from './filters/student-form-error.filter';
import { StudentsService } from './students.service';
import { Public } from '../auth/decorators/route-access.decorator';
import { RegisterStudentDto } from './dto/register-student.dto';
import { Permission } from '../authorization/decorators/permissions-access.decorator';
import { FilteredStudentsDto } from './dto/filter-students.dto';
import { LookupStudentDto } from './dto/lookup-student.dto';
import { AssignStudentToHalaqa } from './dto/assign-student-to-halaqa.dto';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { GuardianDto } from './dto/guardian.dto';
import { SpecialCaseNotesDto } from './dto/special-case-notes.dto';
import { editStudentProfile } from './dto/edit-student-profile.dto';
import { ActorEndpointPermissionScope } from '../authorization/decorators/actor-endpoint-permission-scope.decorator';
import { ScopeType } from '../prisma/generated/client';
import { moveStudent } from './dto/move-student.dto';

@Controller('students')
export class StudentController {
  constructor(
    private readonly studentsService: StudentsService,
    private readonly halaqasService: HalaqasService,
    private readonly authorizationService: AuthorizationService,
  ) {}
  @Post('registration/lookup')
  @Public()
  @HttpCode(200)
  async lookup(@Body() dto: LookupStudentDto) {
    return this.studentsService.lookup(dto);
  }
  // Public: one link for every term; the switch on the forms page opens it.
  @Get('registration')
  @Public()
  @Render('registration/register')
  async showRegistrationForm() {
    const page = await this.studentsService.getRegistrationPage();
    return { ...page, title: 'تسجيل طالب جديد', layout: 'public' };
  }
  // Sent as JSON by register-form.js; errors come back as JSON too (422/409).
  @Post('registration')
  @Public()
  @HttpCode(201)
  async register(@Body() dto: RegisterStudentDto) {
    await this.studentsService.register(dto);
    return { message: 'تم استلام طلب التسجيل' };
  }

  @Get()
  @Permission({
    permission_action: 'read',
    permission_resource: 'students',
  })
  @Render('students/list')
  async showStudents(
    @Query() filterDto: FilteredStudentsDto,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    const permissionKeys = await this.authorizationService.getPermissionKeys(
      actor.id,
    );
    const scopeOf = (permission: string) =>
      [ScopeType.CENTER_WIDE, ScopeType.ASSIGNED_CLASS].find((item) =>
        permissionKeys.has(`${permission}:${item}`),
      ) ?? null;
    const halaqasScope = scopeOf('enrollments:read');
    const guardiansScope = scopeOf('guardians:read');
    const halaqas = halaqasScope
      ? await this.halaqasService.getHalaqaOptions(actor.id, halaqasScope)
      : [];
    const { status, searchField = '', page = 1 } = filterDto;
    const halaqaId =
      halaqas.find(({ id }) => id === filterDto.halaqaId)?.id ?? '';
    const { students, pages, allCount, activeCount } =
      await this.studentsService.getStudents(
        { ...filterDto, halaqaId },
        actor.id,
        scope,
        guardiansScope,
      );
    const link = (to: number) =>
      `/students?${new URLSearchParams({ ...(status && { status }), searchField, halaqaId, page: String(to) })}`;
    return {
      students: students.map(({ enrollments, guardianLinks, ...student }) => {
        const isMine = enrollments.some(
          ({ halaqa }) => halaqa.staffAssignments.length > 0,
        );
        const canSee = (permissionScope: ScopeType | null) =>
          permissionScope === ScopeType.CENTER_WIDE ||
          (permissionScope === ScopeType.ASSIGNED_CLASS && isMine);
        return {
          id: student.id,
          fullName: student.fullName,
          identity:
            student.studentNat.nationalId ?? student.studentNat.passportNumber,
          isActive: enrollments.length > 0,
          halaqas: canSee(halaqasScope)
            ? enrollments.map(({ halaqa }) => halaqa.name).join('، ')
            : '',
          guardian: canSee(guardiansScope) ? guardianLinks[0]?.guardian : null,
        };
      }),
      // A teacher's students are all active.
      tabs:
        scope === ScopeType.CENTER_WIDE
          ? [
              { label: 'الكل', count: allCount },
              { status: 'active', label: 'نشط', count: activeCount },
              {
                status: 'inactive',
                label: 'غير نشط',
                count: allCount - activeCount,
              },
            ].map((tab) => ({ ...tab, isCurrent: tab.status === status }))
          : [],
      halaqas: halaqas.map((halaqa) => ({
        ...halaqa,
        isSelected: halaqa.id === halaqaId,
      })),
      status,
      searchField,
      isFiltered: !!(searchField || halaqaId),
      canViewHalaqas: !!halaqasScope,
      canViewGuardians: !!guardiansScope,
      previous: page > 1 ? link(page - 1) : null,
      next: page < pages ? link(page + 1) : null,
      title: 'الطلاب',
      activeNav: 'students',
      sectionTitle: 'الطلاب',
    };
  }

  @Get(':id')
  @Permission({
    permission_action: 'read',
    permission_resource: 'students',
  })
  @Render('students/detail')
  async showStudent(
    @Param('id', ParseUUIDPipe) studentId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    const { enrollments, guardianLinks, specialCaseNotes, ...student } =
      await this.studentsService.getStudent(studentId, actor.id, scope);
    const permissionKeys = await this.authorizationService.getPermissionKeys(
      actor.id,
    );
    const isInMyHalaqa = enrollments.some(
      ({ endedAt, halaqa }) =>
        !endedAt && !halaqa.archivedAt && halaqa.staffAssignments.length > 0,
    );
    // Each part of the page opens with its own permission.
    const can = (resource: string, action: string) =>
      permissionKeys.has(`${resource}:${action}:CENTER_WIDE`) ||
      (isInMyHalaqa &&
        permissionKeys.has(`${resource}:${action}:ASSIGNED_CLASS`));
    const canInHalaqa = (action: string, isMine: boolean) =>
      permissionKeys.has(`enrollments:${action}:CENTER_WIDE`) ||
      (isMine && permissionKeys.has(`enrollments:${action}:ASSIGNED_CLASS`));
    const canViewGuardians = can('guardians', 'read');
    const canViewNotes = can('special_case_notes', 'read');
    const canViewHalaqas = can('enrollments', 'read');
    return {
      student: {
        ...student,
        birthDateLabel: birthDateLabel(student.dateOfBirth),
        createdLabel: dayLabel(student.createdAt),
        nationalityLabel: nationalityLabel(student.studentNat.nationality),
      },
      guardians: canViewGuardians
        ? guardianLinks.map(({ guardian }) => guardian)
        : [],
      specialCaseNotes: canViewNotes ? specialCaseNotes : null,
      halaqas: canViewHalaqas
        ? enrollments.map(({ halaqa, enrolledAt, endedAt }) => ({
            id: halaqa.id,
            name: halaqa.name,
            termId: halaqa.term.termId,
            isCurrent: !endedAt && !halaqa.archivedAt,
            enrolledLabel: dayLabel(enrolledAt),
            endedLabel: endedAt && dayLabel(endedAt),
            canMove:
              !endedAt &&
              canInHalaqa('update', halaqa.staffAssignments.length > 0),
            canRemove:
              !endedAt &&
              !halaqa.archivedAt &&
              canInHalaqa('delete', halaqa.staffAssignments.length > 0),
          }))
        : [],
      canViewGuardians,
      canViewNotes,
      canViewHalaqas,
      canEdit: can('students', 'update'),
      canEditNotes: can('special_case_notes', 'update'),
      canAddGuardian: can('guardian_student_links', 'create'),
      canEditGuardian: can('guardians', 'update'),
      canRemoveGuardian: can('guardian_student_links', 'delete'),
      canPlace: can('enrollments', 'create'),
      title: student.fullName,
      activeNav: 'students',
      sectionTitle: 'الطلاب',
    };
  }

  @Get(':id/edit')
  @Permission({
    permission_action: 'update',
    permission_resource: 'students',
  })
  @Render('students/edit')
  async showEditStudent(
    @Param('id', ParseUUIDPipe) studentId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    const student = await this.studentsService.getStudent(
      studentId,
      actor.id,
      scope,
    );
    return {
      student: {
        ...student,
        dateOfBirth: student.dateOfBirth.toISOString().slice(0, 10),
      },
      countries: COUNTRIES,
      today: new Date().toISOString().slice(0, 10),
      title: `تعديل بيانات ${student.fullName}`,
      activeNav: 'students',
      sectionTitle: 'الطلاب',
    };
  }

  @Get(':id/place')
  @Permission({
    permission_action: 'create',
    permission_resource: 'enrollments',
  })
  @Render('registrations/place-dialog')
  async showPlaceDialog(
    @Param('id', ParseUUIDPipe) studentId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    const [student, halaqas] = await Promise.all([
      this.studentsService.getStudent(studentId, actor.id, scope),
      this.halaqasService.getHalaqaOptions(actor.id, scope),
    ]);
    const current = student.enrollments
      .filter(({ endedAt }) => !endedAt)
      .map(({ halaqa }) => halaqa.id);
    return {
      student,
      halaqas: halaqas.filter(({ id }) => !current.includes(id)),
      from: 'student',
      activeNav: 'students',
      sectionTitle: 'الطلاب',
    };
  }

  @Get(':id/move/:halaqaId')
  @Permission({
    permission_action: 'update',
    permission_resource: 'enrollments',
  })
  @Render('students/move-dialog')
  async showMoveDialog(
    @Param('id', ParseUUIDPipe) studentId: string,
    @Param('halaqaId', ParseUUIDPipe) halaqaId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    const [{ student, halaqa, currentIds }, halaqas] = await Promise.all([
      this.studentsService.getStudentInHalaqa(
        studentId,
        halaqaId,
        actor.id,
        scope,
      ),
      this.halaqasService.getHalaqaOptions(actor.id, scope),
    ]);
    return {
      student,
      halaqa,
      halaqas: halaqas.filter(({ id }) => !currentIds.includes(id)),
      activeNav: 'students',
      sectionTitle: 'الطلاب',
    };
  }

  @Get(':id/remove/:halaqaId')
  @Permission({
    permission_action: 'delete',
    permission_resource: 'enrollments',
  })
  @Render('students/remove-from-halaqa-dialog')
  async showRemoveFromHalaqaDialog(
    @Param('id', ParseUUIDPipe) studentId: string,
    @Param('halaqaId', ParseUUIDPipe) halaqaId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    return {
      ...(await this.studentsService.getStudentInHalaqa(
        studentId,
        halaqaId,
        actor.id,
        scope,
      )),
      activeNav: 'students',
      sectionTitle: 'الطلاب',
    };
  }

  @Get(':id/special-case-notes')
  @Permission({
    permission_action: 'update',
    permission_resource: 'special_case_notes',
  })
  @Render('students/notes-dialog')
  async showNotesDialog(
    @Param('id', ParseUUIDPipe) studentId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    return {
      student: await this.studentsService.getStudent(
        studentId,
        actor.id,
        scope,
      ),
      activeNav: 'students',
      sectionTitle: 'الطلاب',
    };
  }

  @Get(':id/guardians/new')
  @Permission({
    permission_action: 'create',
    permission_resource: 'guardian_student_links',
  })
  @Render('students/guardian-dialog')
  async showAddGuardianDialog(
    @Param('id', ParseUUIDPipe) studentId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    return {
      student: await this.studentsService.getStudent(
        studentId,
        actor.id,
        scope,
      ),
      heading: 'إضافة ولي أمر',
      formAction: `/students/${studentId}/guardians`,
      activeNav: 'students',
      sectionTitle: 'الطلاب',
    };
  }

  @Get(':id/guardians/:guardianId/edit')
  @Permission({
    permission_action: 'update',
    permission_resource: 'guardians',
  })
  @Render('students/guardian-dialog')
  async showEditGuardianDialog(
    @Param('id', ParseUUIDPipe) studentId: string,
    @Param('guardianId', ParseUUIDPipe) guardianId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    return {
      ...(await this.studentsService.getStudentGuardian(
        studentId,
        guardianId,
        actor.id,
        scope,
      )),
      heading: 'تعديل ولي الأمر',
      formAction: `/students/${studentId}/guardians/${guardianId}/edit`,
      activeNav: 'students',
      sectionTitle: 'الطلاب',
    };
  }

  @Get(':id/guardians/:guardianId/delete')
  @Permission({
    permission_action: 'delete',
    permission_resource: 'guardian_student_links',
  })
  @Render('students/remove-guardian-dialog')
  async showRemoveGuardianDialog(
    @Param('id', ParseUUIDPipe) studentId: string,
    @Param('guardianId', ParseUUIDPipe) guardianId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    return {
      ...(await this.studentsService.getStudentGuardian(
        studentId,
        guardianId,
        actor.id,
        scope,
      )),
      activeNav: 'students',
      sectionTitle: 'الطلاب',
    };
  }

  @Post('assign-student-to-halaqa')
  @Redirect('/registrations/pending', 303)
  @Permission({
    permission_action: 'create',
    permission_resource: 'enrollments',
  })
  async assignStudentToHalaqa(
    @Body() dto: AssignStudentToHalaqa,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    await this.studentsService.assignStudentToHalaqa(
      dto.studentId,
      dto.halaqaId,
      actor.id,
      scope,
    );
    if (dto.from === 'student') return { url: `/students/${dto.studentId}` };
    if (dto.from === 'halaqa') return { url: `/halaqas/${dto.halaqaId}` };
  }

  @Post('edit-student-profile/:id')
  @Permission({
    permission_action: 'update',
    permission_resource: 'students',
  })
  @UseFilters(StudentFormErrorFilter)
  async editStudentProfile(
    @Body() dto: editStudentProfile,
    @CurrentUser() actor: { id: string },
    @Param('id') studentId: string,
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    await this.studentsService.editStudentProfile(
      studentId,
      dto,
      actor.id,
      scope,
    );
    this.backToStudent(request, response, studentId);
  }

  @Post(':id/special-case-notes')
  @Permission({
    permission_action: 'update',
    permission_resource: 'special_case_notes',
  })
  @UseFilters(StudentFormErrorFilter)
  async updateSpecialCaseNotes(
    @Param('id') studentId: string,
    @Body() dto: SpecialCaseNotesDto,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    await this.studentsService.updateSpecialCaseNotes(
      studentId,
      dto.specialCaseNotes,
      actor.id,
      scope,
    );
    this.backToStudent(request, response, studentId);
  }

  @Post(':id/guardians')
  @Permission({
    permission_action: 'create',
    permission_resource: 'guardian_student_links',
  })
  @UseFilters(StudentFormErrorFilter)
  async addGuardian(
    @Param('id') studentId: string,
    @Body() dto: GuardianDto,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    await this.studentsService.addGuardian(studentId, dto, actor.id, scope);
    this.backToStudent(request, response, studentId);
  }

  @Post(':id/guardians/:guardianId/edit')
  @Permission({
    permission_action: 'update',
    permission_resource: 'guardians',
  })
  @UseFilters(StudentFormErrorFilter)
  async updateGuardian(
    @Param('id') studentId: string,
    @Param('guardianId') guardianId: string,
    @Body() dto: GuardianDto,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    await this.studentsService.updateGuardian(
      studentId,
      guardianId,
      dto,
      actor.id,
      scope,
    );
    this.backToStudent(request, response, studentId);
  }

  @Post(':id/guardians/:guardianId/delete')
  @Permission({
    permission_action: 'delete',
    permission_resource: 'guardian_student_links',
  })
  @UseFilters(StudentFormErrorFilter)
  async removeGuardian(
    @Param('id') studentId: string,
    @Param('guardianId') guardianId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    await this.studentsService.removeGuardian(
      studentId,
      guardianId,
      actor.id,
      scope,
    );
    this.backToStudent(request, response, studentId);
  }

  @Post('move-student/:id')
  @Permission({
    permission_action: 'update',
    permission_resource: 'enrollments',
  })
  @UseFilters(StudentFormErrorFilter)
  async moveStudent(
    @Param('id', ParseUUIDPipe) studentId: string,
    @Body() dto: moveStudent,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    await this.studentsService.MoveStudent(studentId, dto, actor.id, scope);
    this.backToStudent(request, response, studentId);
  }

  @Post('remove-student-from-halaqa/:student_id/:halaqa_id')
  @Permission({
    permission_action: 'delete',
    permission_resource: 'enrollments',
  })
  @UseFilters(StudentFormErrorFilter)
  async deleteEnrollment(
    @Param('student_id', ParseUUIDPipe) studentId: string,
    @Param('halaqa_id', ParseUUIDPipe) halaqaId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    await this.studentsService.deleteEnrollment(
      studentId,
      halaqaId,
      actor.id,
      scope,
    );
    // A teacher may no longer reach the student after removing them.
    if (scope === ScopeType.CENTER_WIDE)
      this.backToStudent(request, response, studentId);
    else this.goTo(request, response, `/halaqas/${halaqaId}`);
  }

  private backToStudent(request: Request, response: Response, id: string) {
    this.goTo(request, response, `/students/${id}`);
  }

  private goTo(request: Request, response: Response, location: string) {
    if (request.get('HX-Request') === 'true') {
      response.setHeader('HX-Redirect', location).status(204).send();
      return;
    }
    response.redirect(303, location);
  }
}
