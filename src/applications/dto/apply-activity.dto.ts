import { Transform } from 'class-transformer';
import {
  IsISO8601,
  IsIn,
  IsString,
  Matches,
  ValidateIf,
} from 'class-validator';
import { FormAnswers } from '../../forms/dto/form-answers.decorator';
import { toLatinDigits } from '../../common/latin-digits';
import { NATIONALITY_VALUES } from '../../common/countries';

// Latin digits, capital letters and no spaces.
function latinDigits({ value }: { value: unknown }) {
  return typeof value === 'string'
    ? toLatinDigits(value).replace(/\s/g, '').toUpperCase()
    : value;
}

function normalizeNationality({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

// A public applicant: an existing student, identified by national identity,
// date of birth, plus the answers to the activity's form.
export class ApplyActivityDto {
  @Transform(normalizeNationality)
  @IsString()
  @IsIn(NATIONALITY_VALUES, { message: 'الجنسية غير صالحة' })
  nationality!: string;

  @ValidateIf((dto: ApplyActivityDto) => dto.nationality === 'jordan')
  @Transform(latinDigits)
  @Matches(/^\d{10}$/, { message: 'الرقم الوطني يتكون من 10 أرقام' })
  nationalId?: string;

  @ValidateIf((dto: ApplyActivityDto) => dto.nationality !== 'jordan')
  @Transform(latinDigits)
  @Matches(/^[A-Z0-9]{5,20}$/, { message: 'رقم جواز السفر غير صالح' })
  passportNumber?: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'أدخل تاريخ الميلاد' })
  @IsISO8601({ strict: true }, { message: 'تاريخ الميلاد غير صالح' })
  dateOfBirth!: string;

  @FormAnswers()
  formAnswers!: Record<string, unknown>;
}
