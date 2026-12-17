import { Module } from '@nestjs/common';
import { StudentsService } from './students.service';
import { StudentController } from './students.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { SettingsModule } from '../settings/settings.module';

@Module({
  imports: [PrismaModule, SettingsModule],
  controllers: [StudentController],
  providers: [StudentsService],
})
export class StudentsModule {}
