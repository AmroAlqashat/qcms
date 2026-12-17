import { Controller, Post } from '@nestjs/common';

@Controller('students')
export class StudentsController {
  @Post('register')
  async registerStudent() {}
}
