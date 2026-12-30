import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength } from 'class-validator';
import { cleanPhone, PHONE, PHONE_ERROR } from '../../common/phone';

export class CompleteDelegateProfileDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @MaxLength(100, { message: 'الاسم طويل جدًا' })
  @Matches(/\p{L}.*\p{L}/u, { message: 'أدخل الاسم الكامل' })
  @IsString({ message: 'أدخل الاسم الكامل' })
  name: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? cleanPhone(value) : value,
  )
  @Matches(PHONE, { message: PHONE_ERROR })
  phone: string;
}
