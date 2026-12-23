import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CompleteDelegateProfileDto } from './dto/complete-delegate-profile.dto';

@Injectable()
export class DelegatesService {
  constructor(private readonly prisma: PrismaService) {}

  async getProfile(delegateId: string) {
    return this.prisma.delegates.findUniqueOrThrow({
      where: { id: delegateId },
      select: { name: true, phone: true, halaqaId: true },
    });
  }

  // Saved once: the teacher must be able to trust who did the work.
  async completeProfile(delegateId: string, dto: CompleteDelegateProfileDto) {
    const updated = await this.prisma.delegates.updateMany({
      where: {
        id: delegateId,
        name: null,
        phone: null,
        accessExpiresAt: { gt: new Date() },
      },
      data: { name: dto.name, phone: dto.phone },
    });

    if (updated.count !== 1)
      throw new ConflictException(
        'تم حفظ بياناتك مسبقًا أو انتهت صلاحية الوصول. أعد تسجيل الدخول',
      );

    const { halaqaId } = await this.getProfile(delegateId);
    return `/halaqas/${halaqaId}`;
  }
}
