import { Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module';
import { HalaqasModule } from '../halaqas/halaqas.module';
import { PrismaModule } from '../prisma/prisma.module';
import { RegistrationsController } from './registrations.controller';
import { RegistrationsService } from './registrations.service';

@Module({
  imports: [PrismaModule, AuthorizationModule, HalaqasModule],
  controllers: [RegistrationsController],
  providers: [RegistrationsService],
})
export class RegistrationsModule {}
