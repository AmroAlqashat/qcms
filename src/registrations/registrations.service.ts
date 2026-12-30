import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { formatFormAnswers } from '../activities/helpers/format-form-answers';
import {
  BuiltInFormPurpose,
  Prisma,
  RegistrationStatus,
} from '../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { escapeLike, plainAlef } from '../common/search-text';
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
    const sameName = search
      ? await this.prisma.$queryRaw<
          { id: string }[]
        >`SELECT id FROM "Students" WHERE strpos(translate(lower("fullName"),'أإآ','ااا'),${plainAlef(search)})>0`
      : [];
    const where: Prisma.TermRegistrationsWhereInput = {
      status,
      ...(search
        ? {
            student: {
              OR: [
                { id: { in: sameName.map(({ id }) => id) } },
                {
                  studentNat: { nationalId: { contains: escapeLike(search) } },
                },
                {
                  studentNat: {
                    passportNumber: { contains: escapeLike(search) },
                  },
                },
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
          sentGuardian: true,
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

  // A new student is deleted with the request. A student already in the
  // system stays, and the request is kept with the reason.
  async rejectRegistration(
    id: string,
    rejectionReason: string | undefined,
    actorId: string,
  ) {
    await this.prisma
      .$transaction(
        async (tx) => {
          const { student } = await this.findPending(tx, id);
          const newStudent = await this.findNewStudent(tx, student.id);

          if (!newStudent) {
            if (!rejectionReason)
              throw new UnprocessableEntityException('اكتب سبب الرفض');
            await tx.termRegistrations.update({
              where: { id },
              data: {
                status: RegistrationStatus.REJECTED,
                rejectionReason,
                decidedById: actorId,
                decidedAt: new Date(),
              },
            });
            return;
          }

          await tx.termRegistrations.delete({ where: { id } });
          // The form was sent twice: keep the student for the other request.
          const otherRequests = await tx.termRegistrations.count({
            where: { studentId: student.id },
          });
          if (otherRequests) return;

          await tx.guardianStudentLinks.deleteMany({
            where: { studentId: student.id },
          });
          await tx.students.delete({ where: { id: student.id } });
          await tx.studentNatIds.delete({
            where: { id: newStudent.studentNatId },
          });
          await tx.guardians.deleteMany({
            where: {
              id: {
                in: newStudent.guardianLinks.map((link) => link.guardianId),
              },
              studentLinks: { none: {} },
            },
          });
        },
        { isolationLevel: 'Serializable' },
      )
      .catch(rethrowWriteConflict);
  }

  async getRejectDialog(id: string) {
    const { student } = await this.findPending(this.prisma, id);
    const newStudent = await this.findNewStudent(this.prisma, student.id);
    return { student, isNew: !!newStudent };
  }

  // New: never in a halaqa or an activity.
  private findNewStudent(tx: Prisma.TransactionClient, studentId: string) {
    return tx.students.findFirst({
      where: {
        id: studentId,
        enrollments: { none: {} },
        activityEntries: { none: {} },
        transfers: { none: {} },
      },
      select: {
        studentNatId: true,
        guardianLinks: { select: { guardianId: true } },
      },
    });
  }

  // What the place dialog shows. Only a waiting request opens it.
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
