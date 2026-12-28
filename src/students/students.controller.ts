import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Render,
} from '@nestjs/common';
import { StudentsService } from './students.service';
import { Public } from '../auth/decorators/route-access.decorator';
import { RegisterStudentDto } from './dto/register-student.dto';
import { Permission } from '../authorization/decorators/permissions-access.decorator';
import { LookupStudentDto } from './dto/lookup-student.dto';
import { AssignStudentToHalaqa } from './dto/assign-student-to-halaqa.dto';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { editStudentProfile } from './dto/edit-student-profile.dto';
import { ActorEndpointPermissionScope } from '../authorization/decorators/actor-endpoint-permission-scope.decorator';
import { ScopeType } from '../prisma/generated/client';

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

  @Get('pending-students')
  @Render('students/pending-students')
  @Permission({ permission_resource: 'students', permission_action: 'read' })
  async showPendingStudents() {
    //show pending students. check permissions to show assign to a halaqa button
  }

  @Post('assign-student-to-halaqa')
  @Permission({
    permission_action: 'create',
    permission_resource: 'enrollments',
  })
  async assignStudentToHalaqa(
    @Body() dto: AssignStudentToHalaqa,
    @CurrentUser() actor: { id: string },
  ) {
    await this.studentsService.assignStudentToHalaqa(
      dto.studentId,
      dto.halaqaId,
      actor.id,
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
}
