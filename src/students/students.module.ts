import { Module } from '@nestjs/common';
import { StudentsService } from './students.service';
import { StudentController } from './students.controller';
import { AuthorizationModule } from '../authorization/authorization.module';
import { HalaqasModule } from '../halaqas/halaqas.module';
import { PrismaModule } from '../prisma/prisma.module';
import { SettingsModule } from '../settings/settings.module';

@Module({
  imports: [PrismaModule, SettingsModule, AuthorizationModule, HalaqasModule],
  controllers: [StudentController],
  providers: [StudentsService],
})
export class StudentsModule {}
