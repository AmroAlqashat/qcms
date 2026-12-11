import { Body, Controller, Get, HttpCode, Post, Render } from '@nestjs/common';
import { RegistrationService } from './registration.service';
import { Public } from '../auth/decorators/route-access.decorator';
import { RegisterStudentDto } from './dto/register-student.dto';

@Controller('register')
export class RegistrationController {
  constructor(private readonly registrationService: RegistrationService) {}

  // Public: one link for every term; the switch on the forms page opens it.
  @Get()
  @Public()
  @Render('registration/register')
  async showRegistrationForm() {
    const page = await this.registrationService.getRegistrationPage();
    return { ...page, title: 'تسجيل طالب جديد', layout: 'public' };
  }

  // Sent as JSON by register-form.js; errors come back as JSON too (422/409).
  @Post()
  @Public()
  @HttpCode(201)
  async register(@Body() dto: RegisterStudentDto) {
    await this.registrationService.register(dto);
    return { message: 'تم استلام طلب التسجيل' };
  }
}
