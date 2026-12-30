import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  UnprocessableEntityException,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditAction,
  AuditTarget,
  BuiltInFormPurpose,
  Prisma,
  RegistrationStatus,
  ScopeType,
} from '../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { rethrowWriteConflict } from '../prisma/write-conflict';
import { SettingsService } from '../settings/settings.service';
import { validateFormAnswers } from '../forms/helpers/validate-form-answers';
import { splitAnswers, withFixedFields } from '../common/built-in-forms';
import { NATIONALITY_VALUES } from '../common/countries';
import { cleanPhone, PHONE, PHONE_ERROR, phoneSearch } from '../common/phone';
import { escapeLike, plainAlef } from '../common/search-text';
import { RegisterStudentDto } from './dto/register-student.dto';
import { GuardianDto } from './dto/guardian.dto';
import { FilteredStudentsDto } from './dto/filter-students.dto';
import { LookupStudentDto } from './dto/lookup-student.dto';
import { editStudentProfile } from './dto/edit-student-profile.dto';
import { moveStudent } from './dto/move-student.dto';

const PAGE_SIZE = 20;
const PURPOSE = BuiltInFormPurpose.STUDENT_REGISTRATION;

function dateOfBirthInAmman(value: string | Date): Date {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
      ? date
      : new Date(NaN);
  }

  const instant = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(instant.getTime())) return instant;

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Amman',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value;
  const date = `${part('year')}-${part('month')}-${part('day')}`;
  return new Date(`${date}T00:00:00.000Z`);
}

function isBirthDate(date: Date) {
  return date >= new Date('1900-01-01') && date <= new Date();
}

@Injectable()
export class StudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settingsService: SettingsService,
  ) {}

  // The enrollment is ended, not deleted: its attendance stays.
  async deleteEnrollment(
    studentId: string,
    halaqaId: string,
    actorId: string,
    scope: ScopeType,
  ) {
    await this.prisma
      .$transaction(
        async (tx) => {
          const enrollment = await tx.enrollments.findFirst({
            where: {
              studentId,
              halaqaId,
              endedAt: null,
              halaqa: { archivedAt: null, ...this.teaches(actorId, scope) },
            },
            select: { id: true },
          });
          if (!enrollment)
            throw new NotFoundException('الطالب ليس في هذه الحلقة الآن');

          await tx.enrollments.update({
            where: { id: enrollment.id },
            data: { endedAt: new Date() },
          });
          await tx.auditEvents.create({
            data: {
              actionType: AuditAction.ENROLLMENT_DELETED,
              targetType: AuditTarget.ENROLLMENT,
              targetId: enrollment.id,
              actorId,
              isSuccess: true,
            },
          });
        },
        { isolationLevel: 'Serializable' },
      )
      .catch(rethrowWriteConflict);
  }

  // The old halaqa may be archived, the new one may not.
  async MoveStudent(
    studentId: string,
    dto: moveStudent,
    actorId: string,
    scope: ScopeType,
  ) {
    await this.prisma
      .$transaction(
        async (tx) => {
          const oldEnrollment = await tx.enrollments.findFirst({
            where: {
              studentId,
              halaqaId: dto.oldHalaqaId,
              endedAt: null,
              halaqa: this.teaches(actorId, scope),
            },
            select: { id: true },
          });
          if (!oldEnrollment)
            throw new NotFoundException('الطالب ليس في هذه الحلقة الآن');

          const newHalaqa = await tx.halaqas.findFirst({
            where: {
              id: dto.newHalaqaId,
              archivedAt: null,
              ...this.teaches(actorId, scope),
            },
            select: { id: true },
          });
          if (!newHalaqa)
            throw new NotFoundException('الحلقة الجديدة غير موجودة أو مؤرشفة');
          if (dto.newHalaqaId === dto.oldHalaqaId) return;

          const newEnrollment =
            (await tx.enrollments.findFirst({
              where: { studentId, halaqaId: dto.newHalaqaId, endedAt: null },
              select: { id: true },
            })) ??
            (await tx.enrollments.create({
              data: { studentId, halaqaId: dto.newHalaqaId },
              select: { id: true },
            }));
          await tx.enrollments.update({
            where: { id: oldEnrollment.id },
            data: { endedAt: new Date() },
          });
          await tx.halaqaTransfers.create({
            data: {
              studentId,
              fromHalaqaId: dto.oldHalaqaId,
              toHalaqaId: dto.newHalaqaId,
              actingStaffId: actorId,
            },
          });
          await tx.auditEvents.create({
            data: {
              actionType: AuditAction.STUDENT_MOVED,
              targetType: AuditTarget.ENROLLMENT,
              targetId: newEnrollment.id,
              actorId,
              isSuccess: true,
            },
          });
          // Placing the student is what approves the request.
          await tx.termRegistrations.updateMany({
            where: { studentId, status: RegistrationStatus.PENDING },
            data: {
              status: RegistrationStatus.APPROVED,
              decidedById: actorId,
              decidedAt: new Date(),
            },
          });
        },
        { isolationLevel: 'Serializable' },
      )
      .catch(rethrowWriteConflict);
  }

  private teaches(actorId: string, scope: ScopeType) {
    return scope === ScopeType.CENTER_WIDE
      ? {}
      : { staffAssignments: { some: { staffId: actorId, endedAt: null } } };
  }

  // A teacher reaches only the students who are in their halaqas now.
  private visibility(actorId: string, scope: ScopeType) {
    return scope === ScopeType.CENTER_WIDE
      ? {}
      : {
          enrollments: {
            some: {
              endedAt: null,
              halaqa: {
                archivedAt: null,
                staffAssignments: {
                  some: { staffId: actorId, endedAt: null },
                },
              },
            },
          },
        };
  }

  // Active means in a halaqa now that isn't archived.
  async getStudents(
    filterDto: FilteredStudentsDto,
    actorId: string,
    scope: ScopeType,
    guardiansScope: ScopeType | null,
  ) {
    const { status, halaqaId, page = 1 } = filterDto;
    const search = filterDto.searchField?.trim();
    const sameName = search
      ? await this.prisma.$queryRaw<
          { id: string }[]
        >`SELECT id FROM "Students" WHERE strpos(translate(lower("fullName"),'أإآ','ااا'),${plainAlef(search)})>0`
      : [];
    const active: Prisma.StudentsWhereInput = {
      enrollments: { some: { endedAt: null, halaqa: { archivedAt: null } } },
    };
    // New students stay in the registration requests until they are placed.
    const all: Prisma.StudentsWhereInput = {
      AND: [this.visibility(actorId, scope), { enrollments: { some: {} } }],
    };
    const where: Prisma.StudentsWhereInput = {
      AND: [
        all,
        ...(status === 'active' ? [active] : []),
        ...(status === 'inactive' ? [{ NOT: active }] : []),
        ...(halaqaId
          ? [{ enrollments: { some: { halaqaId, endedAt: null } } }]
          : []),
        ...(search
          ? [
              {
                OR: [
                  { id: { in: sameName.map(({ id }) => id) } },
                  {
                    studentNat: {
                      nationalId: { contains: escapeLike(search) },
                    },
                  },
                  {
                    studentNat: {
                      passportNumber: { contains: escapeLike(search) },
                    },
                  },
                  ...(guardiansScope
                    ? [
                        {
                          AND: [
                            this.visibility(actorId, guardiansScope),
                            {
                              guardianLinks: {
                                some: {
                                  guardian: {
                                    primaryPhone: {
                                      contains: escapeLike(phoneSearch(search)),
                                    },
                                  },
                                },
                              },
                            },
                          ],
                        },
                      ]
                    : []),
                ],
              },
            ]
          : []),
      ],
    };
    const [students, total, allCount, activeCount] = await Promise.all([
      this.prisma.students.findMany({
        where,
        orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: {
          id: true,
          fullName: true,
          studentNat: true,
          guardianLinks: {
            select: {
              guardian: { select: { fullName: true, primaryPhone: true } },
            },
            orderBy: { guardian: { fullName: 'asc' } },
          },
          enrollments: {
            where: { endedAt: null, halaqa: { archivedAt: null } },
            orderBy: { halaqa: { name: 'asc' } },
            select: {
              halaqa: {
                select: {
                  name: true,
                  staffAssignments: {
                    where: { staffId: actorId, endedAt: null },
                    select: { id: true },
                  },
                },
              },
            },
          },
        },
      }),
      this.prisma.students.count({ where }),
      this.prisma.students.count({ where: all }),
      this.prisma.students.count({ where: { AND: [all, active] } }),
    ]);
    return {
      students,
      pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
      allCount,
      activeCount,
    };
  }

  async getStudent(studentId: string, actorId: string, scope: ScopeType) {
    const student = await this.prisma.students.findFirst({
      where: { id: studentId, ...this.visibility(actorId, scope) },
      select: {
        id: true,
        fullName: true,
        dateOfBirth: true,
        studentPhone: true,
        school: true,
        specialCaseNotes: true,
        createdAt: true,
        studentNat: true,
        guardianLinks: {
          select: { guardian: true },
          orderBy: { guardian: { fullName: 'asc' } },
        },
        enrollments: {
          orderBy: { enrolledAt: 'desc' },
          select: {
            enrolledAt: true,
            endedAt: true,
            halaqa: {
              select: {
                id: true,
                name: true,
                archivedAt: true,
                term: { select: { termId: true } },
                staffAssignments: {
                  where: { staffId: actorId, endedAt: null },
                  select: { id: true },
                },
              },
            },
          },
        },
      },
    });
    if (!student) throw new NotFoundException('الطالب غير موجود');
    return student;
  }

  async getStudentGuardian(
    studentId: string,
    guardianId: string,
    actorId: string,
    scope: ScopeType,
  ) {
    const student = await this.getStudent(studentId, actorId, scope);
    const link = student.guardianLinks.find(
      ({ guardian }) => guardian.id === guardianId,
    );
    if (!link) throw new NotFoundException('ولي الأمر غير موجود');
    return { student, guardian: link.guardian };
  }

  // What the move and remove dialogs show.
  async getStudentInHalaqa(
    studentId: string,
    halaqaId: string,
    actorId: string,
    scope: ScopeType,
  ) {
    const student = await this.getStudent(studentId, actorId, scope);
    const current = student.enrollments
      .filter(({ endedAt }) => !endedAt)
      .map(({ halaqa }) => halaqa);
    const halaqa = current.find(
      ({ id, staffAssignments }) =>
        id === halaqaId &&
        (scope === ScopeType.CENTER_WIDE || staffAssignments.length),
    );
    if (!halaqa) throw new NotFoundException('الطالب ليس في هذه الحلقة الآن');
    return { student, halaqa, currentIds: current.map(({ id }) => id) };
  }

  async editStudentProfile(
    studentId: string,
    dto: editStudentProfile,
    actorId: string,
    scope: ScopeType,
  ) {
    const { nationality, nationalId, passportNumber } = dto.studentNatId;
    const isJordanian = nationality === 'jordan';
    const birthDate = dateOfBirthInAmman(dto.Students.dateOfBirth);
    if (!isBirthDate(birthDate))
      throw new UnprocessableEntityException('تاريخ الميلاد غير صالح');

    await this.changeStudent(studentId, actorId, scope, async (tx) => {
      await tx.students.update({
        where: { id: studentId },
        data: {
          fullName: dto.Students.fullName.trim(),
          dateOfBirth: birthDate,
          studentPhone: dto.Students.studentPhone ?? null,
          school: dto.Students.school?.trim() || null,
          studentNat: {
            update: {
              nationality,
              nationalId: isJordanian ? nationalId : null,
              passportNumber: isJordanian ? null : passportNumber,
            },
          },
        },
      });
    });
  }

  async updateSpecialCaseNotes(
    studentId: string,
    specialCaseNotes: string,
    actorId: string,
    scope: ScopeType,
  ) {
    await this.changeStudent(studentId, actorId, scope, async (tx) => {
      await tx.students.update({
        where: { id: studentId },
        data: { specialCaseNotes: specialCaseNotes.trim() || null },
      });
    });
  }

  async addGuardian(
    studentId: string,
    dto: GuardianDto,
    actorId: string,
    scope: ScopeType,
  ) {
    const { linkGuardianId, ...data } = dto;
    await this.changeStudent(studentId, actorId, scope, async (tx) => {
      // The same phone is the same person: link them, don't add them twice.
      const saved = await tx.guardians.findFirst({
        where: { primaryPhone: dto.primaryPhone },
        select: { id: true, fullName: true },
      });
      const guardian =
        saved ?? (await tx.guardians.create({ data, select: { id: true } }));

      const link = { studentId, guardianId: guardian.id };
      if (await tx.guardianStudentLinks.findFirst({ where: link }))
        throw new ConflictException('ولي الأمر مضاف لهذا الطالب مسبقًا');
      if (
        saved &&
        linkGuardianId !== saved.id &&
        plainAlef(saved.fullName) !== plainAlef(dto.fullName)
      )
        throw new ConflictException({
          message: `هذا الرقم مسجل باسم ${saved.fullName}. هل تريد ربطه بالطالب؟`,
          linkGuardianId: saved.id,
        });
      await tx.guardianStudentLinks.create({ data: link });
    });
  }

  // Siblings share the guardian, so the change shows for all of them.
  async updateGuardian(
    studentId: string,
    guardianId: string,
    dto: GuardianDto,
    actorId: string,
    scope: ScopeType,
  ) {
    await this.changeStudent(studentId, actorId, scope, async (tx) => {
      const link = await tx.guardianStudentLinks.findFirst({
        where: { studentId, guardianId },
        select: { id: true },
      });
      if (!link) throw new NotFoundException('ولي الأمر غير موجود');

      const samePhone = await tx.guardians.findFirst({
        where: { primaryPhone: dto.primaryPhone, id: { not: guardianId } },
        select: { id: true },
      });
      if (samePhone)
        throw new ConflictException('رقم الهاتف مسجل لولي أمر آخر');

      await tx.guardians.update({
        where: { id: guardianId },
        data: {
          fullName: dto.fullName,
          primaryPhone: dto.primaryPhone,
          secondaryPhone: dto.secondaryPhone ?? null,
        },
      });
    });
  }

  async removeGuardian(
    studentId: string,
    guardianId: string,
    actorId: string,
    scope: ScopeType,
  ) {
    await this.changeStudent(studentId, actorId, scope, async (tx) => {
      const removed = await tx.guardianStudentLinks.deleteMany({
        where: { studentId, guardianId },
      });
      if (!removed.count) throw new NotFoundException('ولي الأمر غير موجود');
    });
  }

  // Every change to a student: check access, save, and log who did it.
  private async changeStudent(
    studentId: string,
    actorId: string,
    scope: ScopeType,
    change: (tx: Prisma.TransactionClient) => Promise<void>,
  ) {
    await this.prisma
      .$transaction(
        async (tx) => {
          const student = await tx.students.findFirst({
            where: { id: studentId, ...this.visibility(actorId, scope) },
            select: { id: true },
          });
          if (!student) throw new NotFoundException('الطالب غير موجود');

          await change(tx);
          await tx.auditEvents.create({
            data: {
              actionType: AuditAction.STUDENT_UPDATED,
              targetType: AuditTarget.STUDENT,
              targetId: studentId,
              actorId,
              isSuccess: true,
            },
          });
        },
        { isolationLevel: 'Serializable' },
      )
      .catch((error: unknown) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        )
          throw new ConflictException('رقم الهوية مسجل لطالب آخر');
        rethrowWriteConflict(error);
      });
  }

  async assignStudentToHalaqa(
    studentId: string,
    halaqaId: string,
    actorId: string,
    scope: ScopeType,
  ) {
    await this.prisma
      .$transaction(
        async (tx) => {
          const halaqa = await tx.halaqas.findFirst({
            where: {
              id: halaqaId,
              archivedAt: null,
              ...(scope === ScopeType.CENTER_WIDE
                ? {}
                : {
                    staffAssignments: {
                      some: { staffId: actorId, endedAt: null },
                    },
                  }),
            },
            select: { id: true },
          });
          if (!halaqa)
            throw new NotFoundException('الحلقة غير موجودة أو مؤرشفة');

          const student = await tx.students.findUnique({
            where: { id: studentId },
            select: {
              enrollments: {
                where: { halaqaId, endedAt: null },
                select: { id: true },
              },
            },
          });
          if (!student) throw new NotFoundException('الطالب غير موجود');
          if (student.enrollments.length)
            throw new ConflictException('الطالب مسجل في هذه الحلقة مسبقًا');

          // A returning student gets a new row; the ended one is kept.
          const enrollment = await tx.enrollments.create({
            data: { studentId, halaqaId },
            select: { id: true },
          });
          await tx.auditEvents.create({
            data: {
              actionType: AuditAction.STUDENT_ASSIGNED,
              targetType: AuditTarget.ENROLLMENT,
              targetId: enrollment.id,
              actorId,
              isSuccess: true,
            },
          });
          // Placing the student is what approves the request.
          await tx.termRegistrations.updateMany({
            where: { studentId, status: RegistrationStatus.PENDING },
            data: {
              status: RegistrationStatus.APPROVED,
              decidedById: actorId,
              decidedAt: new Date(),
            },
          });
        },
        { isolationLevel: 'Serializable' },
      )
      .catch(rethrowWriteConflict);
  }

  // Match any timestamp on the submitted birth-date calendar day.
  async lookup(dto: LookupStudentDto) {
    const identityFilter =
      dto.nationality === 'jordan'
        ? Prisma.sql`identity."nationalId" = ${dto.nationalId ?? ''}`
        : Prisma.sql`identity."passportNumber" = ${dto.passportNumber ?? ''}`;
    const [match] = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT student."id"
      FROM "Students" AS student
      JOIN "StudentNatIds" AS identity
        ON identity."id" = student."studentNatId"
      WHERE identity."nationality" = ${dto.nationality}
        AND ${identityFilter}
        AND student."dateOfBirth"::date = ${dto.dateOfBirth}::date
      LIMIT 1
    `;

    if (!match) throw new NotFoundException('لم يتم العثور على الطالب');
    const student = await this.prisma.students.findUnique({
      where: { id: match.id },
      select: {
        fullName: true,
        studentPhone: true,
        school: true,
        termRegistrations: {
          orderBy: { submittedAt: 'desc' },
          take: 1,
          select: { formAnswers: true },
        },
        guardianLinks: {
          select: {
            guardian: {
              select: {
                fullName: true,
                primaryPhone: true,
                secondaryPhone: true,
              },
            },
          },
          take: 1,
        },
      },
    });
    if (!student) throw new NotFoundException('لم يتم العثور على الطالب');

    const guardian = student.guardianLinks[0]?.guardian;
    const answers = {
      ...(student.termRegistrations[0]?.formAnswers as Prisma.JsonObject),
    };
    // The form is public, so health notes never come back.
    delete answers.specialNeedsClarification;
    return {
      ...answers,
      schoolName: student.school ?? '',
      studentPhone: student.studentPhone ?? '',
      studentFullName: student.fullName,
      guardianFullName: guardian?.fullName ?? '',
      guardianPrimaryPhone: guardian?.primaryPhone ?? '',
      guardianSecondaryPhone: guardian?.secondaryPhone ?? '',
    };
  }

  // Open only while the switch is on, a term is active and the form exists.
  private async getOpenForm() {
    const [status, form] = await Promise.all([
      this.settingsService.getRegistrationStatus(),
      this.prisma.forms.findUnique({
        where: { builtInType: PURPOSE },
        select: { form: true },
      }),
    ]);
    return status.isOpen && form ? withFixedFields(PURPOSE, form.form) : null;
  }

  async getRegistrationPage() {
    const [form, centerName] = await Promise.all([
      this.getOpenForm(),
      this.prisma.settings.findUnique({
        where: { key: 'centerName' },
        select: { value: true },
      }),
    ]);

    // The page is public: send the form schema only while it is open.
    return {
      form,
      isOpen: form !== null,
      centerName: typeof centerName?.value === 'string' ? centerName.value : '',
    };
  }

  async register(dto: RegisterStudentDto) {
    const form = await this.getOpenForm();
    if (!form) throw new ConflictException('التسجيل مغلق حاليًا');

    const result = validateFormAnswers(form, dto.formAnswers);
    if (result.error !== undefined)
      throw new UnprocessableEntityException({
        message: result.error,
        errors: { formAnswers: result.error },
      });

    const { fixedValues, formAnswers } = splitAnswers(PURPOSE, result.answers);
    await this.saveRegistration(fixedValues, formAnswers);
  }

  private async saveRegistration(
    fixedValues: Record<string, unknown>,
    formAnswers: Record<string, unknown>,
  ) {
    const fullName = fixedValues.studentFullName;
    const dateOfBirth = fixedValues.dateOfBirth;
    const guardianPrimaryPhone = fixedValues.guardianPrimaryPhone;
    const guardianSecondaryPhone = fixedValues.guardianSecondaryPhone
      ? fixedValues.guardianSecondaryPhone
      : null;
    const guardianName = fixedValues.guardianFullName;
    const optionalFormText = (key: string) => {
      const value = formAnswers[key];
      if (value === undefined || value === null || value === '') return null;
      if (typeof value !== 'string') {
        throw new UnprocessableEntityException(`قيمة الحقل ${key} غير صالحة`);
      }
      return value.trim() || null;
    };
    const phoneAnswer = optionalFormText('studentPhone');
    const studentPhone = phoneAnswer && cleanPhone(phoneAnswer);
    if (studentPhone) formAnswers.studentPhone = studentPhone;
    const school = optionalFormText('schoolName');
    const specialNeedsNote = optionalFormText('specialNeedsClarification');
    if (typeof fullName !== 'string' || !/\p{L}.*\p{L}/u.test(fullName)) {
      throw new UnprocessableEntityException('أدخل اسم الطالب بشكل صحيح');
    }
    if (typeof dateOfBirth !== 'string' && !(dateOfBirth instanceof Date)) {
      throw new UnprocessableEntityException('تاريخ الميلاد مطلوب');
    }
    if (
      typeof guardianPrimaryPhone !== 'string' ||
      !PHONE.test(guardianPrimaryPhone)
    ) {
      throw new UnprocessableEntityException(PHONE_ERROR);
    }
    if (
      guardianSecondaryPhone !== null &&
      (typeof guardianSecondaryPhone !== 'string' ||
        !PHONE.test(guardianSecondaryPhone))
    ) {
      throw new UnprocessableEntityException(PHONE_ERROR);
    }
    if (studentPhone && !PHONE.test(studentPhone)) {
      throw new UnprocessableEntityException(PHONE_ERROR);
    }
    if (
      typeof guardianName !== 'string' ||
      !/\p{L}.*\p{L}/u.test(guardianName)
    ) {
      throw new UnprocessableEntityException('أدخل اسم ولي الأمر بشكل صحيح');
    }
    const birthDate = dateOfBirthInAmman(dateOfBirth);
    if (!isBirthDate(birthDate)) {
      throw new UnprocessableEntityException('تاريخ الميلاد غير صالح');
    }

    let identity: {
      nationality: string;
      nationalId: string | null;
      passportNumber: string | null;
    };

    if (
      typeof fixedValues.nationality !== 'string' ||
      !NATIONALITY_VALUES.some((value) => value === fixedValues.nationality)
    ) {
      throw new UnprocessableEntityException('الجنسية غير صالحة');
    }

    if (fixedValues.nationality === 'jordan') {
      if (
        typeof fixedValues.nationalId !== 'string' ||
        !/^\d{10}$/.test(fixedValues.nationalId)
      ) {
        throw new UnprocessableEntityException(
          'الرقم الوطني يتكون من 10 أرقام',
        );
      }
      identity = {
        nationality: 'jordan',
        nationalId: fixedValues.nationalId,
        passportNumber: null,
      };
    } else {
      if (
        typeof fixedValues.passportNumber !== 'string' ||
        !/^[A-Z0-9]{5,20}$/.test(fixedValues.passportNumber)
      ) {
        throw new UnprocessableEntityException('رقم جواز السفر غير صالح');
      }
      identity = {
        nationality: fixedValues.nationality,
        passportNumber: fixedValues.passportNumber,
        nationalId: null,
      };
    }

    try {
      return await this.prisma
        .$transaction(
          async (tx) => {
            const existingIdentity = await tx.studentNatIds.findFirst({
              where: identity,
              include: {
                student: {
                  include: { guardianLinks: { select: { guardian: true } } },
                },
              },
            });

            let studentId = existingIdentity?.student?.id;
            let savedGuardians =
              existingIdentity?.student?.guardianLinks.map(
                ({ guardian }) => guardian,
              ) ?? [];

            if (!studentId) {
              // A guardian we already have is linked as is: this form is public.
              const guardian =
                (await tx.guardians.findFirst({
                  where: { primaryPhone: guardianPrimaryPhone },
                })) ??
                (await tx.guardians.create({
                  data: {
                    fullName: guardianName,
                    primaryPhone: guardianPrimaryPhone,
                    secondaryPhone: guardianSecondaryPhone,
                  },
                }));
              savedGuardians = [guardian];

              const studentNatId = await tx.studentNatIds.create({
                data: identity,
                select: { id: true },
              });

              const student = await tx.students.create({
                data: {
                  studentNatId: studentNatId.id,
                  fullName: fullName.trim(),
                  dateOfBirth: birthDate,
                  studentPhone,
                  school,
                  specialCaseNotes: specialNeedsNote,
                },
                select: { id: true },
              });
              studentId = student.id;
              await tx.guardianStudentLinks.create({
                data: { guardianId: guardian.id, studentId: studentId },
              });
            } else {
              if (
                existingIdentity?.student?.dateOfBirth
                  .toISOString()
                  .slice(0, 10) !== birthDate.toISOString().slice(0, 10)
              )
                throw new ConflictException(
                  'رقم الهوية وتاريخ الميلاد غير متطابقين. تحقق منهما أو تواصل مع إدارة المركز',
                );
              const waiting = await tx.termRegistrations.findFirst({
                where: { studentId, status: RegistrationStatus.PENDING },
                select: { id: true },
              });
              if (waiting)
                throw new ConflictException(
                  'يوجد طلب تسجيل لهذا الطالب بانتظار القرار. لا يمكن إرسال طلب آخر',
                );
              await tx.students.update({
                where: { id: studentId },
                data: {
                  ...(studentPhone ? { studentPhone } : {}),
                  ...(school ? { school } : {}),
                  ...(specialNeedsNote
                    ? {
                        specialCaseNotes: [
                          existingIdentity?.student?.specialCaseNotes,
                          specialNeedsNote,
                        ]
                          .filter((note): note is string => Boolean(note))
                          .join('\n'),
                      }
                    : {}),
                },
              });
            }
            // The public form never says it: only the staff see the difference.
            const isSavedGuardian = savedGuardians.some(
              (guardian) =>
                guardian.primaryPhone === guardianPrimaryPhone &&
                plainAlef(guardian.fullName) === plainAlef(guardianName.trim()),
            );
            return tx.termRegistrations.create({
              data: {
                studentId,
                status: 'PENDING',
                sentGuardian: isSavedGuardian
                  ? null
                  : `${guardianName.trim()} · ${guardianPrimaryPhone}`,
                formAnswers: formAnswers as Prisma.InputJsonValue,
              },
            });
          },
          { isolationLevel: 'Serializable' },
        )
        .catch(rethrowWriteConflict);
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') {
          throw new ConflictException('تم تسجيل هذا الطالب مسبقًا');
        }
      }
      if (error instanceof ConflictException) throw error;
      throw new InternalServerErrorException('تعذر إتمام طلب التسجيل');
    }
  }

  async isStudentActive(studentId: string) {
    const studentHalaqas = await this.prisma.enrollments.count({
      where: { studentId: studentId },
    });
    if (studentHalaqas) return true;
    return false;
  }
}
