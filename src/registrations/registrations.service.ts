import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { formatFormAnswers } from '../activities/helpers/format-form-answers';
import {
  BuiltInFormPurpose,
  Prisma,
  RegistrationStatus,
} from '../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { rethrowWriteConflict } from '../prisma/write-conflict';
import { FilteredRegistrationsDto } from './dto/filter-registrations.dto';

const PAGE_SIZE = 20;

@Injectable()
export class RegistrationsService {
  constructor(private readonly prisma: PrismaService) {}

  // Only basic details: whoever places students sees every waiting student.
  async getPendingStudents() {
    return this.prisma.termRegistrations.findMany({
      where: { status: RegistrationStatus.PENDING },
      orderBy: { submittedAt: 'asc' },
      select: {
        id: true,
        submittedAt: true,
        student: {
          select: { id: true, fullName: true, dateOfBirth: true, school: true },
        },
      },
    });
  }

  async getRegistrations(filterDto: FilteredRegistrationsDto) {
    const { status, page = 1 } = filterDto;
    const search = filterDto.searchField?.trim();
    const where: Prisma.TermRegistrationsWhereInput = {
      status,
      ...(search
        ? {
            student: {
              OR: [
                { fullName: { contains: search, mode: 'insensitive' } },
                { studentNat: { nationalId: { contains: search } } },
                { studentNat: { passportNumber: { contains: search } } },
              ],
            },
          }
        : {}),
    };
    const [registrations, total, counts] = await Promise.all([
      this.prisma.termRegistrations.findMany({
        where,
        // Waiting requests: the oldest first. Decided ones: the newest first.
        orderBy: {
          submittedAt: status === RegistrationStatus.PENDING ? 'asc' : 'desc',
        },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: {
          id: true,
          submittedAt: true,
          student: {
            select: {
              fullName: true,
              specialCaseNotes: true,
              studentNat: true,
              _count: { select: { enrollments: true } },
            },
          },
        },
      }),
      this.prisma.termRegistrations.count({ where }),
      this.prisma.termRegistrations.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
    ]);

    return {
      registrations,
      total,
      pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
      counts: Object.fromEntries(
        counts.map(({ status, _count }) => [status, _count._all]),
      ),
    };
  }

  async getRegistration(id: string) {
    const [registration, form] = await Promise.all([
      this.prisma.termRegistrations.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          submittedAt: true,
          decidedAt: true,
          decidedById: true,
          rejectionReason: true,
          formAnswers: true,
          student: {
            select: {
              id: true,
              fullName: true,
              dateOfBirth: true,
              studentPhone: true,
              school: true,
              specialCaseNotes: true,
              studentNat: true,
              guardianLinks: { select: { guardian: true } },
              enrollments: {
                orderBy: { enrolledAt: 'desc' },
                select: {
                  endedAt: true,
                  halaqa: { select: { name: true } },
                },
              },
            },
          },
        },
      }),
      this.prisma.forms.findUnique({
        where: { builtInType: BuiltInFormPurpose.STUDENT_REGISTRATION },
        select: { form: true },
      }),
    ]);
    if (!registration) throw new NotFoundException('الطلب غير موجود');

    const decidedBy = registration.decidedById
      ? await this.prisma.staffMembers.findUnique({
          where: { id: registration.decidedById },
          select: { fullName: true },
        })
      : null;
    return {
      ...registration,
      decidedBy: decidedBy?.fullName,
      sections: formatFormAnswers(form?.form, registration.formAnswers),
    };
  }

  async rejectRegistration(
    id: string,
    rejectionReason: string,
    actorId: string,
  ) {
    await this.prisma
      .$transaction(
        async (tx) => {
          await this.findPending(tx, id);
          await tx.termRegistrations.update({
            where: { id },
            data: {
              status: RegistrationStatus.REJECTED,
              rejectionReason,
              decidedById: actorId,
              decidedAt: new Date(),
            },
          });
        },
        { isolationLevel: 'Serializable' },
      )
      .catch(rethrowWriteConflict);
  }

  // What the reject and place dialogs show. Only a waiting request opens them.
  async getPendingStudent(id: string) {
    return (await this.findPending(this.prisma, id)).student;
  }

  private async findPending(tx: Prisma.TransactionClient, id: string) {
    const registration = await tx.termRegistrations.findUnique({
      where: { id },
      select: {
        status: true,
        student: { select: { id: true, fullName: true } },
      },
    });
    if (!registration) throw new NotFoundException('الطلب غير موجود');
    if (registration.status !== RegistrationStatus.PENDING)
      throw new ConflictException('تم البت في هذا الطلب مسبقًا');
    return registration;
  }
}
