import { Module } from '@nestjs/common';
import { StudentsController } from './students.controller';
import { StudentsService } from './students.service';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [PrismaModule, AuthorizationModule, AuditModule],
  controllers: [StudentsController],
  providers: [StudentsService],
})
export class StudentsModule {}
