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
  BuiltInFormPurpose,
  Prisma,
} from '../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { validateFormAnswers } from '../forms/helpers/validate-form-answers';
import { splitAnswers, withFixedFields } from '../common/built-in-forms';
import { NATIONALITY_VALUES } from '../common/countries';
import { RegisterStudentDto } from './dto/register-student.dto';
import { LookupStudentDto } from './dto/lookup-student.dto';
import { editStudentProfile } from './dto/edit-student-profile.dto';
import { ScopeType } from '@prisma/client';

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

  async editStudentProfile(
    studentId: string,
    dto: editStudentProfile,
    actorId: string,
    scope: ScopeType,
  ) {
    if (
      scope === ScopeType.ASSIGNED_CLASS &&
      !(await this.staffAssignedToStudent(studentId, actorId))
    ) {
      throw new ForbiddenException('you may not edit this student profile');
    }

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const existingStudent = await tx.students.findUnique({
            where: { id: studentId },
            include: {
              guardianLinks: {
                where: { removedAt: null },
                select: { guardianId: true },
              },
            },
          });

          if (!existingStudent) {
            throw new NotFoundException('الطالب غير موجود');
          }

          const birthDate = dateOfBirthInAmman(dto.Students.dateOfBirth);
          if (Number.isNaN(birthDate.getTime())) {
            throw new UnprocessableEntityException('تاريخ الميلاد غير صالح');
          }

          const student = await tx.students.update({
            where: { id: studentId },
            data: {
              fullName: dto.Students.fullName.trim(),
              dateOfBirth: birthDate,
              studentPhone: dto.Students.studentPhone?.trim() || null,
              school: dto.Students.school?.trim() || null,
              specialCaseNotes: dto.Students.specialCaseNotes?.trim() || null,
            },
          });

          await tx.studentNatIds.update({
            where: { id: existingStudent.studentNatId },
            data:
              dto.studentNatId.nationality === 'jordan'
                ? {
                    nationality: 'jordan',
                    nationalId: dto.studentNatId.nationalId,
                    passportNumber: null,
                  }
                : {
                    nationality: dto.studentNatId.nationality,
                    nationalId: null,
                    passportNumber: dto.studentNatId.passportNumber,
                  },
          });
          for (let i = 0; existingStudent.guardianLinks.length; i++) {
            const guardianInfo = await tx.guardians.findUnique({
              where: { id: existingStudent.guardianLinks[i].guardianId },
              include: { studentLinks: { select: { studentId: true } } },
            });
            if (guardianInfo?.studentLinks.length === 1) {
              await tx.guardians.update({
                where: { id: existingStudent.guardianLinks[i].guardianId },
                data: {
                  fullName: dto.guardians[i].fullName,
                  primaryPhone: dto.guardians[i].primaryPhone,
                  secondaryPhone: dto.guardians[i].secondaryPhone,
                },
              });
            } else {
              await tx.guardians.create({
                data: {
                  fullName: dto.guardians[i].fullName,
                  primaryPhone: dto.guardians[i].primaryPhone,
                  secondaryPhone: dto.guardians[i].secondaryPhone,
                },
              });
              if (
                guardianInfo?.studentLinks.length !== undefined &&
                guardianInfo?.studentLinks.length > 1
              )
                await tx.guardianStudentLinks.updateMany({
                  where: {
                    guardianId: existingStudent.guardianLinks[i].guardianId,
                    studentId: studentId,
                  },
                  data: { removedAt: new Date() },
                });
            }
          }
          return student;
        },
        { isolationLevel: 'Serializable' },
      );
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('البيانات المدخلة مستخدمة مسبقًا');
      }
      throw error;
    }
  }

  async assignStudentToHalaqa(
    studentId: string,
    halaqaId: string,
    actorId: string,
  ) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await tx.enrollments.create({
            data: { studentId, halaqaId },
          });
          await tx.auditEvents.create({
            data: {
              actionType: AuditAction.STUDENT_ASSIGNED,
              targetType: 'STUDENT',
              targetId: studentId,
              actorId,
              isSuccess: true,
            },
          });
        },
        { isolationLevel: 'Serializable' },
      );
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2034') {
          throw new ConflictException('حدث تعارض أثناء الحفظ، حاول مرة أخرى');
        }
        if (error.code === 'P2002') {
          throw new ConflictException('الطالب مسجل في هذه الحلقة مسبقًا');
        }
        if (error.code === 'P2003' || error.code === 'P2025') {
          throw new NotFoundException('الطالب أو الحلقة غير موجودة');
        }
      }
      throw new InternalServerErrorException('تعذر إسناد الطالب إلى الحلقة');
    }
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
        guardianLinks: {
          where: { removedAt: null },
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
    return {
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

  async staffAssignedToStudent(
    studentId: string,
    actorId: string,
  ): Promise<boolean> {
    const studentHalaqas = await this.prisma.enrollments.findMany({
      include: { halaqa: { select: { id: true, archivedAt: true } } },
      where: { studentId, endedAt: null },
    });

    for (const studentHalaqa of studentHalaqas) {
      const teacherassignedToStudent =
        await this.prisma.staffClassAssignments.findFirst({
          where: { staffId: actorId, halaqaId: studentHalaqa.id },
        });
      if (teacherassignedToStudent) return true;
    }
    return false;
  }
}
