import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { DelegatesController } from './delegates.controller';
import { DelegatesService } from './delegates.service';

@Module({
  imports: [PrismaModule],
  controllers: [DelegatesController],
  providers: [DelegatesService],
})
export class DelegatesModule {}
