import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { BuiltInFormPurpose, Prisma } from '../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { validateFormAnswers } from '../forms/helpers/validate-form-answers';
import { splitAnswers, withFixedFields } from '../common/built-in-forms';
import { RegisterStudentDto } from './dto/register-student.dto';

const PURPOSE = BuiltInFormPurpose.STUDENT_REGISTRATION;

@Injectable()
export class RegistrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settingsService: SettingsService,
  ) {}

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
      if (typeof fullName !== 'string' || !fullName.trim()) {
        throw new UnprocessableEntityException('اسم الطالب مطلوب');
      }
      if (typeof dateOfBirth !== 'string' && !(dateOfBirth instanceof Date)) {
        throw new UnprocessableEntityException('تاريخ الميلاد مطلوب');
      }

      const birthDate =
        dateOfBirth instanceof Date ? dateOfBirth : new Date(dateOfBirth);
      if (Number.isNaN(birthDate.getTime())) {
        throw new UnprocessableEntityException('تاريخ الميلاد غير صالح');
      }

      let identity: {
        nationality: string;
        nationalId: string | null;
        passportNumber: string | null;
      };

      if (fixedValues.nationality === 'jordan') {
        if (typeof fixedValues.nationalId !== 'string' || !fixedValues.nationalId) {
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
        if (
          typeof fixedValues.foreignNationality !== 'string' ||
          !fixedValues.foreignNationality
        ) {
          throw new UnprocessableEntityException('الجنسية المطلوبة');
        }
        identity = {
          nationality: fixedValues.foreignNationality,
          passportNumber: fixedValues.passportNumber,
          nationalId: null,
        };
      }

      try {
        return await this.prisma.$transaction(async (tx) => {
          const existingIdentity = await tx.studentNatIds.findFirst({
            where: identity,
            include: { student: true },
          });

          let studentId = existingIdentity?.student?.id;

          if (!studentId) {
            const studentNatId = await tx.studentNatIds.create({
              data: identity,
              select: { id: true },
            });

            const student = await tx.students.create({
              data: {
                studentNatId: studentNatId.id,
                fullName: fullName.trim(),
                dateOfBirth: birthDate,
              },
              select: { id: true },
            });
            studentId = student.id;
          }

          return tx.termRegistrations.create({
            data: {
              studentId,
              status: 'PENDING',
              formAnswers: formAnswers as Prisma.InputJsonValue,
            },
          });
        });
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
}
