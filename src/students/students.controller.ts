import { Body, Controller, Get, HttpCode, Post, Render } from '@nestjs/common';
import { StudentsService } from './students.service';
import { Public } from '../auth/decorators/route-access.decorator';
import { RegisterStudentDto } from './dto/register-student.dto';
import { Permission } from '../authorization/decorators/permissions-access.decorator';

@Controller('students')
export class StudentController {
  constructor(private readonly studentsService: StudentsService) {}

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
  @Permission({permission_resource: 'students', permission_action: 'view'})
  async showPendingStudents() {
    //show pending students. check permissions to show assign to a halaqa button
  }
}
