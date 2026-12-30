import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AuditAction,
  AuditTarget,
  Prisma,
  ScopeType,
} from '../prisma/generated/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { rethrowWriteConflict } from '../prisma/write-conflict';
import { createHalaqaDto } from './dto/create-halaqa.dto';
import { HalaqaAttendanceDto } from './dto/halaqa-attendance.dto';
import { isInTerm, isMeetingDay, today } from './helpers/session-day';

@Injectable()
export class HalaqasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getActiveTerm(termId: string) {
    if (!termId) throw new NotFoundException('الفصل غير موجود أو مؤرشف');
    const term = await this.prisma.terms.findFirst({
      where: { termId, archivedAt: null },
      select: { id: true, termId: true },
    });
    if (!term) throw new NotFoundException('الفصل غير موجود أو مؤرشف');
    return term;
  }

  async getActiveTerms() {
    return this.prisma.terms.findMany({
      where: { archivedAt: null },
      select: { id: true, termId: true },
      orderBy: { termId: 'desc' },
    });
  }

  private visibility(actorId: string, scope: ScopeType) {
    if (scope !== ScopeType.CENTER_WIDE && scope !== ScopeType.ASSIGNED_CLASS) {
      throw new ForbiddenException('لا تملك صلاحية عرض هذه الحلقة');
    }
    return scope === ScopeType.CENTER_WIDE
      ? {}
      : {
          OR: [
            { staffAssignments: { some: { staffId: actorId, endedAt: null } } },
            // A delegate only reaches the halaqas the teacher chose.
            { delegatePermissions: { some: { delegateId: actorId } } },
          ],
        };
  }

  async getMyHalaqas(actorId: string) {
    return this.prisma.halaqas.findMany({
      where: {
        archivedAt: null,
        ...this.visibility(actorId, ScopeType.ASSIGNED_CLASS),
      },
      orderBy: [{ term: { termId: 'desc' } }, { name: 'asc' }],
      select: {
        id: true,
        name: true,
        meetingDays: true,
        term: { select: { termId: true } },
        _count: {
          select: { enrollments: { where: { endedAt: null } } },
        },
      },
    });
  }

  // An archived halaqa keeps the students who were moved out of it later.
  private async studentsIn(id: string): Promise<Prisma.EnrollmentsWhereInput> {
    const halaqa = await this.prisma.halaqas.findUnique({
      where: { id },
      select: { archivedAt: true },
    });
    return halaqa?.archivedAt
      ? { OR: [{ endedAt: null }, { endedAt: { gte: halaqa.archivedAt } }] }
      : { endedAt: null };
  }

  async getHalaqa(id: string, actorId: string, scope: ScopeType) {
    const enrolled = await this.studentsIn(id);
    const halaqa = await this.prisma.halaqas.findFirst({
      where: { id, ...this.visibility(actorId, scope) },
      select: {
        id: true,
        name: true,
        archivedAt: true,
        meetingDays: true,
        term: { select: { id: true, termId: true } },
        enrollments: {
          where: enrolled,
          orderBy: { student: { fullName: 'asc' } },
          select: {
            enrolledAt: true,
            student: { select: { id: true, fullName: true } },
          },
        },
        _count: {
          select: {
            enrollments: { where: enrolled },
            staffAssignments: { where: { endedAt: null } },
          },
        },
      },
    });
    if (!halaqa) throw new NotFoundException('الحلقة غير موجودة');
    return halaqa;
  }

  async createHalaqa(dto: createHalaqaDto, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const term = await tx.terms.findFirst({
        where: { termId: dto.termId, archivedAt: null },
        select: { id: true },
      });
      if (!term) throw new NotFoundException('الفصل غير موجود أو مؤرشف');

      const halaqa = await tx.halaqas.create({
        data: {
          name: dto.name,
          meetingDays: {
            startTime: dto.meetingDays.startTime,
            endTime: dto.meetingDays.endTime,
          },
          termId: term.id,
        },
        select: { id: true, termId: true },
      });
      await this.audit.record(tx, {
        actorId,
        targetId: halaqa.id,
        isSuccess: true,
        targetType: AuditTarget.HALAQA,
        actionType: AuditAction.HALAQA_CREATED,
      });
      return halaqa;
    });
  }

  async updateHalaqa(id: string, dto: createHalaqaDto, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.halaqas.findFirst({
        where: { id, archivedAt: null },
        select: { id: true },
      });
      if (!current) {
        throw new NotFoundException('الحلقة غير موجودة أو مؤرشفة');
      }

      const term = await tx.terms.findFirst({
        where: { termId: dto.termId, archivedAt: null },
        select: { id: true },
      });
      if (!term) throw new NotFoundException('الفصل غير موجود أو مؤرشف');

      const halaqa = await tx.halaqas.update({
        where: { id },
        data: {
          name: dto.name,
          meetingDays: {
            startTime: dto.meetingDays.startTime,
            endTime: dto.meetingDays.endTime,
          },
          termId: term.id,
        },
        select: { id: true },
      });
      await this.audit.record(tx, {
        actorId,
        targetId: halaqa.id,
        isSuccess: true,
        targetType: AuditTarget.HALAQA,
        actionType: AuditAction.HALAQA_EDITED,
      });
      return halaqa;
    });
  }

  async isAssigned(actorId: string, id: string) {
    return !!(await this.prisma.halaqas.findFirst({
      where: { id, ...this.visibility(actorId, ScopeType.ASSIGNED_CLASS) },
      select: { id: true },
    }));
  }

  async isDelegated(delegateId: string, id: string, action: string) {
    return !!(await this.prisma.delegatePermissions.findFirst({
      where: {
        delegateId,
        halaqaId: id,
        permission: {
          permission_resources: { eng_name: 'halaqa_attendance' },
          permission_actions: { eng_name: action },
        },
      },
      select: { id: true },
    }));
  }

  // Halaqas the teacher can choose for a delegate.
  async getHalaqaOptions(actorId: string, scope: ScopeType) {
    return this.prisma.halaqas.findMany({
      where: { archivedAt: null, ...this.visibility(actorId, scope) },
      orderBy: [{ term: { termId: 'desc' } }, { name: 'asc' }],
      select: { id: true, name: true, term: { select: { termId: true } } },
    });
  }

  async getAttendance(
    id: string,
    actorId: string,
    scope: ScopeType,
    date: string,
  ) {
    const halaqa = await this.prisma.halaqas.findFirst({
      where: { id, ...this.visibility(actorId, scope) },
      select: {
        id: true,
        name: true,
        archivedAt: true,
        meetingDays: true,
        term: { select: { startDate: true, endDate: true } },
        enrollments: {
          where: await this.studentsIn(id),
          orderBy: { student: { fullName: 'asc' } },
          select: {
            id: true,
            enrolledAt: true,
            student: { select: { fullName: true } },
            halaqaAttendances: {
              where: { sessionDate: new Date(date) },
              select: { status: true },
            },
          },
        },
      },
    });
    if (!halaqa) throw new NotFoundException('الحلقة غير موجودة');
    return {
      ...halaqa,
      enrollments: halaqa.enrollments.filter(
        ({ enrolledAt, halaqaAttendances }) =>
          halaqaAttendances.length || today(enrolledAt) <= date,
      ),
    };
  }

  async getLastSessionDate(id: string) {
    const last = await this.prisma.halaqaAttendances.findFirst({
      where: { enrollment: { halaqaId: id, ...(await this.studentsIn(id)) } },
      orderBy: { sessionDate: 'desc' },
      select: { sessionDate: true },
    });
    return last?.sessionDate.toISOString().slice(0, 10);
  }

  async getAttendanceSummary(
    id: string,
    actorId: string,
    scope: ScopeType,
    from: string,
    to: string,
  ) {
    const sessionDate = { gte: new Date(from), lte: new Date(to) };
    const halaqa = await this.prisma.halaqas.findFirst({
      where: { id, ...this.visibility(actorId, scope) },
      select: {
        id: true,
        name: true,
        archivedAt: true,
        enrollments: {
          where: await this.studentsIn(id),
          orderBy: { student: { fullName: 'asc' } },
          select: {
            student: { select: { fullName: true } },
            halaqaAttendances: {
              where: { sessionDate },
              select: { status: true, sessionDate: true },
            },
          },
        },
      },
    });
    if (!halaqa) throw new NotFoundException('الحلقة غير موجودة');
    return halaqa;
  }

  async takeAttendance(
    id: string,
    actorId: string,
    scope: ScopeType,
    dto: HalaqaAttendanceDto,
    // When a delegate took it, the time they sent it, not when it was accepted.
    takenAt = new Date(),
  ) {
    await this.prisma
      .$transaction(
        async (tx) => {
          const halaqa = await tx.halaqas.findFirst({
            where: { id, archivedAt: null, ...this.visibility(actorId, scope) },
            select: {
              meetingDays: true,
              term: { select: { startDate: true, endDate: true } },
              enrollments: {
                where: { endedAt: null },
                select: { id: true, enrolledAt: true },
              },
            },
          });
          if (!halaqa)
            throw new NotFoundException('الحلقة غير موجودة أو مؤرشفة');
          if (dto.date > today(takenAt))
            throw new ForbiddenException('لا يمكن تسجيل حضور يوم لم يأتِ بعد');
          if (!isInTerm(halaqa.term, dto.date))
            throw new ForbiddenException('هذا اليوم خارج تواريخ الفصل');
          if (!isMeetingDay(halaqa.meetingDays, dto.date))
            throw new ForbiddenException('لا تلتقي الحلقة في هذا اليوم');

          // Only the students who had joined by that day.
          const ids = new Set(
            halaqa.enrollments
              .filter((e) => today(e.enrolledAt) <= dto.date)
              .map((e) => e.id),
          );
          if (
            dto.students.length !== ids.size ||
            dto.students.some((student) => !ids.has(student.enrollmentId))
          )
            throw new UnprocessableEntityException(
              'تغيرت قائمة الطلاب. أعد تحميل الصفحة',
            );

          const saved = await tx.halaqaAttendances.createMany({
            data: dto.students.map((student) => ({
              enrollmentId: student.enrollmentId,
              status: student.status,
              sessionDate: new Date(dto.date),
              attendedAt: takenAt,
              recordedById: actorId,
            })),
            skipDuplicates: true,
          });
          // Fewer rows saved means this day already has attendance.
          if (saved.count !== dto.students.length)
            throw new ConflictException('سُجّل حضور هذا اليوم من قبل');

          await this.audit.record(tx, {
            actorId,
            targetId: id,
            isSuccess: true,
            targetType: AuditTarget.HALAQA,
            actionType: AuditAction.HALAQA_ATTENDANCE,
          });
        },
        { isolationLevel: 'Serializable' },
      )
      .catch(rethrowWriteConflict);
  }

  async updateAttendance(
    id: string,
    actorId: string,
    scope: ScopeType,
    dto: HalaqaAttendanceDto,
  ) {
    await this.prisma
      .$transaction(
        async (tx) => {
          const halaqa = await tx.halaqas.findFirst({
            where: { id, archivedAt: null, ...this.visibility(actorId, scope) },
            select: {
              enrollments: {
                where: { endedAt: null },
                select: {
                  halaqaAttendances: {
                    where: { sessionDate: new Date(dto.date) },
                    select: { id: true, enrollmentId: true, status: true },
                  },
                },
              },
            },
          });
          if (!halaqa)
            throw new NotFoundException('الحلقة غير موجودة أو مؤرشفة');

          const saved = halaqa.enrollments.flatMap((e) => e.halaqaAttendances);
          if (!saved.length)
            throw new NotFoundException('لم يُسجّل حضور هذا اليوم بعد');

          const statuses = new Map(
            dto.students.map((student) => [
              student.enrollmentId,
              student.status,
            ]),
          );
          if (
            statuses.size !== saved.length ||
            saved.some((row) => !statuses.has(row.enrollmentId))
          )
            throw new UnprocessableEntityException(
              'تغيرت قائمة الطلاب. أعد تحميل الصفحة',
            );

          const changed = saved.filter(
            (row) => statuses.get(row.enrollmentId) !== row.status,
          );
          if (!changed.length) return;

          for (const row of changed) {
            await tx.halaqaAttendances.update({
              where: { id: row.id },
              data: { status: statuses.get(row.enrollmentId) },
            });
          }
          await this.audit.record(tx, {
            actorId,
            targetId: id,
            isSuccess: true,
            targetType: AuditTarget.HALAQA,
            actionType: AuditAction.HALAQA_ATTENDANCE_EDITED,
          });
        },
        { isolationLevel: 'Serializable' },
      )
      .catch(rethrowWriteConflict);
  }
}
