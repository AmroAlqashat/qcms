import { Transform } from 'class-transformer';
import { IsISO8601, Matches } from 'class-validator';
import { FormAnswers } from '../../forms/dto/form-answers.decorator';
import { toLatinDigits } from '../../common/latin-digits';

// Latin digits and no spaces.
function latinDigits({ value }: { value: unknown }) {
  return typeof value === 'string'
    ? toLatinDigits(value).replace(/\s/g, '')
    : value;
}

// A public applicant: an existing student, identified by national ID and
// date of birth, plus the answers to the activity's form.
export class ApplyActivityDto {
  @Transform(latinDigits)
  @Matches(/^\d{1,20}$/, { message: 'أدخل الرقم الوطني بالأرقام فقط' })
  nationalId!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'أدخل تاريخ الميلاد' })
  @IsISO8601({ strict: true }, { message: 'تاريخ الميلاد غير صالح' })
  dateOfBirth!: string;

  @FormAnswers()
  formAnswers!: Record<string, unknown>;
}
