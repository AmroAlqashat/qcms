import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Redirect,
  Render,
} from '@nestjs/common';
import { StudentsService } from './students.service';
import { Public } from '../auth/decorators/route-access.decorator';
import { RegisterStudentDto } from './dto/register-student.dto';
import { Permission } from '../authorization/decorators/permissions-access.decorator';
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
  constructor(private readonly studentsService: StudentsService) {}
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
  }

  @Post('edit-student-profile/:id')
  @Permission({
    permission_action: 'update',
    permission_resource: 'students',
  })
  async editStudentProfile(
    @Body() dto: editStudentProfile,
    @CurrentUser() actor: { id: string },
    @Param('id') studentId: string,
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    await this.studentsService.editStudentProfile(
      studentId,
      dto,
      actor.id,
      scope,
    );
  }

  @Post(':id/special-case-notes')
  @Permission({
    permission_action: 'update',
    permission_resource: 'special_case_notes',
  })
  async updateSpecialCaseNotes(
    @Param('id') studentId: string,
    @Body() dto: SpecialCaseNotesDto,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    await this.studentsService.updateSpecialCaseNotes(
      studentId,
      dto.specialCaseNotes,
      actor.id,
      scope,
    );
  }

  @Post(':id/guardians')
  @Permission({
    permission_action: 'create',
    permission_resource: 'guardian_student_links',
  })
  async addGuardian(
    @Param('id') studentId: string,
    @Body() dto: GuardianDto,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    await this.studentsService.addGuardian(studentId, dto, actor.id, scope);
  }

  @Post(':id/guardians/:guardianId/edit')
  @Permission({
    permission_action: 'update',
    permission_resource: 'guardians',
  })
  async updateGuardian(
    @Param('id') studentId: string,
    @Param('guardianId') guardianId: string,
    @Body() dto: GuardianDto,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    await this.studentsService.updateGuardian(
      studentId,
      guardianId,
      dto,
      actor.id,
      scope,
    );
  }

  @Post(':id/guardians/:guardianId/delete')
  @Permission({
    permission_action: 'delete',
    permission_resource: 'guardian_student_links',
  })
  async removeGuardian(
    @Param('id') studentId: string,
    @Param('guardianId') guardianId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    await this.studentsService.removeGuardian(
      studentId,
      guardianId,
      actor.id,
      scope,
    );
  }

  @Post('move-student/:id')
  @Permission({
    permission_action: 'update',
    permission_resource: 'enrollments',
  })
  async moveStudent(
    @Param('id') studentId: string,
    @Body() dto: moveStudent,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    return await this.studentsService.MoveStudent(
      studentId,
      dto,
      actor.id,
      scope,
    );
  }

  @Post('remove-student-from-halaqa/:student_id/:halaqa_id')
  @Permission({
    permission_action: 'delete',
    permission_resource: 'enrollments',
  })
  async deleteEnrollment(
    @Param('student_id') studentId: string,
    @Param('halaqa_id') halaqaId: string,
    @CurrentUser() actor: { id: string },
    @ActorEndpointPermissionScope() scope: ScopeType,
  ) {
    return await this.studentsService.deleteEnrollment(
      studentId,
      halaqaId,
      actor.id,
      scope,
    );
  }
}
