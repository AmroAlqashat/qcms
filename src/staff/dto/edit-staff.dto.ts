import { JobTitle } from '../../prisma/generated/client';
import {
  IsDate,
  IsString,
  IsEnum,
  Matches,
  MaxDate,
  MaxLength,
  MinDate,
  MinLength,
  ValidateIf,
  isISO8601,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { toLatinDigits } from '../../common/latin-digits';
import { cleanPhone, PHONE, PHONE_ERROR } from '../../common/phone';

export class EditStaffDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @Matches(/\p{L}.*\p{L}/u, { message: 'أدخل اسمًا صحيحًا' })
  @IsString({ message: 'الاسم الكامل يجب أن يكون نصًا' })
  @MinLength(2, { message: 'يجب ألا يقل الاسم الكامل عن حرفين' })
  @MaxLength(100, { message: 'يجب ألا يتجاوز الاسم الكامل 100 حرف' })
  fullName: string;

  // Someone editing only their own profile doesn't send a title.
  @ValidateIf(({ jobTitle }: EditStaffDto) => jobTitle !== undefined)
  @IsEnum(JobTitle, { message: 'اختر مسمى وظيفيًا من القائمة.' })
  jobTitle?: JobTitle;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? toLatinDigits(value).replace(/\s/g, '').toUpperCase()
      : value,
  )
  @Matches(/^[A-Z0-9]{5,20}$/, {
    message: 'رقم الهوية من 5 إلى 20 حرفًا إنجليزيًا أو رقمًا',
  })
  nationalId: string;

  @Transform(
    ({ value }: { value: unknown }) => {
      if (
        typeof value !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !isISO8601(value, { strict: true })
      ) {
        return new Date(NaN);
      }

      return new Date(`${value}T00:00:00.000Z`);
    },
    { toClassOnly: true },
  )
  @MinDate(new Date('1900-01-01'), { message: 'تاريخ الميلاد غير صالح' })
  @MaxDate(() => new Date(), { message: 'تاريخ الميلاد غير صالح' })
  @IsDate({ message: 'تاريخ الميلاد غير صالح' })
  dateOfBirth: Date;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? cleanPhone(value) : value,
  )
  @Matches(PHONE, { message: PHONE_ERROR })
  phoneNumber: string;
}
