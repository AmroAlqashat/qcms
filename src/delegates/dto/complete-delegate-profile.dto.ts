import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { toLatinDigits } from '../../common/latin-digits';

export class CompleteDelegateProfileDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @MaxLength(100, { message: 'الاسم طويل جدًا' })
  @MinLength(2, { message: 'أدخل الاسم الكامل' })
  @IsString({ message: 'أدخل الاسم الكامل' })
  name: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? toLatinDigits(value).replace(/\s/g, '') : value,
  )
  @Matches(/^\+?\d{7,20}$/, { message: 'أدخل رقم هاتف صحيحًا بالأرقام فقط' })
  phone: string;
}
