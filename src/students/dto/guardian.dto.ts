import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { toLatinDigits } from '../../common/latin-digits';

const PHONE = /^\+?\d{7,20}$/;

function cleanPhone({ value }: { value: unknown }) {
  return typeof value === 'string'
    ? toLatinDigits(value).replace(/\s/g, '') || undefined
    : value;
}

export class GuardianDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'اسم ولي الأمر مطلوب' })
  @IsNotEmpty({ message: 'اسم ولي الأمر مطلوب' })
  @MaxLength(100, { message: 'الاسم طويل جدًا' })
  fullName!: string;

  @Transform(cleanPhone)
  @Matches(PHONE, { message: 'أدخل رقم هاتف صحيحًا بالأرقام فقط' })
  primaryPhone!: string;

  @Transform(cleanPhone)
  @IsOptional()
  @Matches(PHONE, { message: 'أدخل رقم هاتف صحيحًا بالأرقام فقط' })
  secondaryPhone?: string;
}
