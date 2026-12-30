import { Transform } from 'class-transformer';
import { toLatinDigits } from '../../common/latin-digits';
import { cleanPhone, PHONE, PHONE_ERROR } from '../../common/phone';
import {
  IsDate,
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxDate,
  MaxLength,
  MinDate,
  MinLength,
  isISO8601,
} from 'class-validator';

export class CompleteOnboardingProfileDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @Matches(/\p{L}.*\p{L}/u, { message: 'أدخل اسمًا صحيحًا' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  fullName: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim()
      ? value.trim().toLowerCase()
      : undefined,
  )
  email?: string;

  @IsOptional()
  @Matches(/^[A-Z0-9]{5,20}$/, {
    message: 'رقم الهوية من 5 إلى 20 حرفًا إنجليزيًا أو رقمًا',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? toLatinDigits(value).replace(/\s/g, '').toUpperCase() || undefined
      : value,
  )
  nationalId?: string;

  @IsOptional()
  @Matches(PHONE, { message: PHONE_ERROR })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? cleanPhone(value) || undefined : value,
  )
  phone?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === '') return undefined;
    if (
      typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !isISO8601(value, { strict: true })
    ) {
      return new Date(NaN);
    }
    return new Date(`${value}T00:00:00.000Z`);
  })
  @MinDate(new Date('1900-01-01'), { message: 'تاريخ الميلاد غير صالح' })
  @MaxDate(() => new Date(), { message: 'تاريخ الميلاد غير صالح' })
  @IsDate({ message: 'تاريخ الميلاد غير صالح' })
  dateOfBirth?: Date;
}
