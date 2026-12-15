import { Controller, Get, Post } from '@nestjs/common';
import { Permission } from '../authorization/decorators/permissions-access.decorator';

@Controller('students')
export class StudentsController {

    @Post("register")
    async registerStudent() {

    }
}
