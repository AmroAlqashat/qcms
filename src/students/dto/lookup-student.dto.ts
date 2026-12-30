import { Transform } from 'class-transformer';
import {
  IsISO8601,
  IsIn,
  IsString,
  Matches,
  ValidateIf,
} from 'class-validator';
import { toLatinDigits } from '../../common/latin-digits';
import { NATIONALITY_VALUES } from '../../common/countries';

function latinDigits({ value }: { value: unknown }) {
  return typeof value === 'string'
    ? toLatinDigits(value).replace(/\s/g, '').toUpperCase()
    : value;
}

function normalizeNationality({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

export class LookupStudentDto {
  @Transform(normalizeNationality)
  @IsString()
  @IsIn(NATIONALITY_VALUES, { message: 'الجنسية غير صالحة' })
  nationality!: string;

  @ValidateIf((dto: LookupStudentDto) => dto.nationality === 'jordan')
  @Transform(latinDigits)
  @Matches(/^\d{10}$/, { message: 'الرقم الوطني يتكون من 10 أرقام' })
  nationalId?: string;

  @ValidateIf((dto: LookupStudentDto) => dto.nationality !== 'jordan')
  @Transform(latinDigits)
  @Matches(/^[A-Z0-9]{5,20}$/, { message: 'رقم جواز السفر غير صالح' })
  passportNumber?: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'أدخل تاريخ الميلاد' })
  @IsISO8601({ strict: true }, { message: 'تاريخ الميلاد غير صالح' })
  dateOfBirth!: string;
}
