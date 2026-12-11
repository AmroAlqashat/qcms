import {
  ConflictException,
  Injectable,
  NotImplementedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { BuiltInFormPurpose } from '../prisma/generated/client';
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

  // TODO(student registration): find or create the student and guardian,
  // then a PENDING TermRegistrations row that keeps formAnswers.
  private saveRegistration(
    fixedValues: Record<string, unknown>,
    formAnswers: Record<string, unknown>,
  ): Promise<void> {
    void fixedValues;
    void formAnswers;
    return Promise.reject(
      new NotImplementedException('حفظ طلبات التسجيل قيد التطوير'),
    );
  }
}
