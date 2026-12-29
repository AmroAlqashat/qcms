import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  UnprocessableEntityException,
  NotFoundException,
  ForbiddenException,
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
import { RegisterStudentDto } from './dto/register-student.dto';
import { GuardianDto } from './dto/guardian.dto';
import { LookupStudentDto } from './dto/lookup-student.dto';
import { editStudentProfile } from './dto/edit-student-profile.dto';
import { moveStudent } from './dto/move-student.dto';
import { TransactionIsolationLevel } from '../prisma/generated/internal/prismaNamespace';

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

@Injectable()
export class StudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settingsService: SettingsService,
  ) {}

  
  async deleteEnrollment(
    studentId: string,
    halaqaId: string,
    actorId: string,
    scope: ScopeType,
  ) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          if (scope === ScopeType.ASSIGNED_CLASS) {
            const halaqaAuth = await tx.staffClassAssignments.findFirst({
              where: {halaqaId: halaqaId, staffId: actorId, endedAt: null},
              select: { id: true }
            });
            if (!halaqaAuth)
              throw new ForbiddenException('you may not perform this action');
          }
          
          const halaqa = await tx.halaqas.findUnique({
            where: { id: halaqaId, archivedAt: null },
            select: { id: true },
          });
          const student = await tx.students.findUnique({
            where: { id: studentId },
            select: { id: true }
          });
          const enrollment = await tx.enrollments.findFirst({
            where: { studentId: studentId, halaqaId: halaqaId },
            orderBy: { endedAt: 'desc' },
          })

          if (!halaqa)
            throw new NotFoundException('halaqa not found');
          if (!student)
            throw new NotFoundException('student not found');
          if (!enrollment)
            return ;
          if(enrollment.endedAt === null)
            await tx.enrollments.update({
              where: { id: enrollment.id },
              data: { endedAt: new Date() },
            });
          return enrollment;
        },
        { isolationLevel: TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      rethrowWriteConflict(error);
    }
  }

  async MoveStudent(
    studentId: string,
    dto: moveStudent,
    actorId: string,
    scope: ScopeType,
  ) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          if (scope === ScopeType.ASSIGNED_CLASS) {
            const oldHalaqaAuth = await tx.staffClassAssignments.findFirst({
              where: { halaqaId: dto.oldHalaqaId, staffId: actorId },
              select: { id: true },
            });
            const newHalaqaAuth = await tx.staffClassAssignments.findFirst({
              where: {
                halaqaId: dto.newHalaqaId,
                staffId: actorId,
                endedAt: null,
              },
              select: { id: true },
            });

            if (!oldHalaqaAuth || !newHalaqaAuth)
              throw new ForbiddenException('you may not perform this action');
          }
          const oldHalaqaEnrollmentExists = await tx.enrollments.findFirst({
            where: { studentId: studentId, halaqaId: dto.oldHalaqaId },
            select: { id: true },
          });
          const newHalaqaExists = await tx.halaqas.findUnique({
            where: { id: dto.newHalaqaId, archivedAt: null },
            select: { id: true },
          });
          const studentExists = await tx.students.findUnique({
            where: { id: studentId },
            select: { id: true },
          });

          if (!studentExists) throw new NotFoundException('student not found');

          if (!oldHalaqaEnrollmentExists)
            throw new NotFoundException('old enrolment Not Found');

          if (!newHalaqaExists)
            throw new NotFoundException('new halaqa not found');

          if (dto.newHalaqaId === dto.oldHalaqaId)
            return oldHalaqaEnrollmentExists;

          let newEnrollmentExists = await tx.enrollments.findFirst({
            where: {
              studentId: studentId,
              halaqaId: dto.newHalaqaId,
              endedAt: null,
            },
          });

          if (!newEnrollmentExists)
            newEnrollmentExists = await tx.enrollments.create({
              data: {
                studentId: studentId,
                halaqaId: dto.newHalaqaId,
              },
            });
          await tx.enrollments.update({
            where: { id: oldHalaqaEnrollmentExists.id },
            data: { endedAt: new Date() },
          });
          await tx.halaqaTransfers.create({
            data: {
              studentId: studentId,
              fromHalaqaId: dto.oldHalaqaId,
              toHalaqaId: dto.newHalaqaId,
              actingStaffId: actorId,
            },
          });
          await tx.auditEvents.create({
            data: {
              actionType: AuditAction.STUDENT_MOVED,
              targetId: newEnrollmentExists.id,
              targetType: AuditTarget.ENROLLMENT,
              actorId: actorId,
              isSuccess: true,
            },
          });
          return newEnrollmentExists;
        },
        { isolationLevel: 'Serializable' },
      );
    } catch (error) {
      rethrowWriteConflict(error);
    }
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

  async editStudentProfile(
    studentId: string,
    dto: editStudentProfile,
    actorId: string,
    scope: ScopeType,
  ) {
    const { nationality, nationalId, passportNumber } = dto.studentNatId;
    const isJordanian = nationality === 'jordan';
    const birthDate = dateOfBirthInAmman(dto.Students.dateOfBirth);
    if (Number.isNaN(birthDate.getTime()))
      throw new UnprocessableEntityException('تاريخ الميلاد غير صالح');

    await this.changeStudent(studentId, actorId, scope, async (tx) => {
      await tx.students.update({
        where: { id: studentId },
        data: {
          fullName: dto.Students.fullName.trim(),
          dateOfBirth: birthDate,
          studentPhone: dto.Students.studentPhone?.trim() || null,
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
    await this.changeStudent(studentId, actorId, scope, async (tx) => {
      // The same phone is the same person: link them, don't add them twice.
      const guardian =
        (await tx.guardians.findFirst({
          where: { primaryPhone: dto.primaryPhone },
          select: { id: true },
        })) ??
        (await tx.guardians.create({ data: { ...dto }, select: { id: true } }));

      const link = { studentId, guardianId: guardian.id };
      if (await tx.guardianStudentLinks.findFirst({ where: link }))
        throw new ConflictException('ولي الأمر مضاف لهذا الطالب مسبقًا');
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
    const studentPhone = optionalFormText('studentPhone');
    const school = optionalFormText('schoolName');
    const specialNeedsNote = optionalFormText('specialNeedsClarification');
    if (typeof fullName !== 'string' || !fullName.trim()) {
      throw new UnprocessableEntityException('اسم الطالب مطلوب');
    }
    if (typeof dateOfBirth !== 'string' && !(dateOfBirth instanceof Date)) {
      throw new UnprocessableEntityException('تاريخ الميلاد مطلوب');
    }
    if (
      typeof guardianPrimaryPhone !== 'string' ||
      !guardianPrimaryPhone.trim()
    ) {
      throw new UnprocessableEntityException(
        'atleast one phone number is required',
      );
    }
    if (
      guardianSecondaryPhone !== null &&
      (typeof guardianSecondaryPhone !== 'string' ||
        !guardianSecondaryPhone.trim())
    ) {
      throw new UnprocessableEntityException('invalid secondary phone number');
    }
    if (typeof guardianName !== 'string' || !guardianName.trim()) {
      throw new UnprocessableEntityException('invalid guardian name');
    }
    const birthDate = dateOfBirthInAmman(dateOfBirth);
    if (Number.isNaN(birthDate.getTime())) {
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
        !fixedValues.nationalId
      ) {
        throw new UnprocessableEntityException('الرقم الوطني مطلوب');
      }
      identity = {
        nationality: 'jordan',
        nationalId: fixedValues.nationalId,
        passportNumber: null,
      };
    } else {
      if (
        typeof fixedValues.passportNumber !== 'string' ||
        !fixedValues.passportNumber
      ) {
        throw new UnprocessableEntityException('رقم جواز السفر مطلوب');
      }
      identity = {
        nationality: fixedValues.nationality,
        passportNumber: fixedValues.passportNumber,
        nationalId: null,
      };
    }

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const existingIdentity = await tx.studentNatIds.findFirst({
            where: identity,
            include: { student: true },
          });

          let studentId = existingIdentity?.student?.id;
          let guardianId: string;

          if (!studentId) {
            const existingGaurdian = await tx.guardians.findFirst({
              where: { primaryPhone: guardianPrimaryPhone },
            });
            if (existingGaurdian?.id) {
              guardianId = existingGaurdian?.id;
              await tx.guardians.update({
                where: { id: guardianId },
                data: {
                  fullName: guardianName,
                  secondaryPhone: guardianSecondaryPhone,
                },
              });
            } else {
              const guardian = await tx.guardians.create({
                data: {
                  fullName: guardianName,
                  primaryPhone: guardianPrimaryPhone,
                  secondaryPhone: guardianSecondaryPhone,
                },
              });
              guardianId = guardian.id;
            }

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
              data: { guardianId: guardianId, studentId: studentId },
            });
          } else if (studentPhone || school || specialNeedsNote) {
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
            await tx.guardians.updateMany({
              where: { primaryPhone: guardianPrimaryPhone },
              data: {
                secondaryPhone: guardianSecondaryPhone,
                fullName: guardianName,
              },
            });
          }
          return tx.termRegistrations.create({
            data: {
              studentId,
              status: 'PENDING',
              formAnswers: formAnswers as Prisma.InputJsonValue,
            },
          });
        },
        { isolationLevel: 'Serializable' },
      );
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
