import { Module } from '@nestjs/common';
import { ActivitiesModule } from '../activities/activities.module';
import { AuditModule } from '../audit/audit.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { HalaqasModule } from '../halaqas/halaqas.module';
import { PrismaModule } from '../prisma/prisma.module';
import { SettingsModule } from '../settings/settings.module';
import { DelegatesController } from './delegates.controller';
import { DelegatesService } from './delegates.service';
import { CreateDelegateErrorFilter } from './filters/create-delegate-error.filter';

@Module({
  imports: [
    PrismaModule,
    AuditModule,
    AuthorizationModule,
    ActivitiesModule,
    HalaqasModule,
    SettingsModule,
  ],
  controllers: [DelegatesController],
  providers: [DelegatesService, CreateDelegateErrorFilter],
  exports: [DelegatesService],
})
export class DelegatesModule {}
