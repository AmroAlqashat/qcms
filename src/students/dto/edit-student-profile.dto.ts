import { Transform, Type } from 'class-transformer';
import {
  IsDefined,
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { NATIONALITY_VALUES } from '../../common/countries';
import { toLatinDigits } from '../../common/latin-digits';
import { cleanPhone, PHONE, PHONE_ERROR } from '../../common/phone';

export class StudentNatIdProfileDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsIn(NATIONALITY_VALUES, { message: 'الجنسية غير صالحة' })
  nationality!: string;

  @ValidateIf((dto: StudentNatIdProfileDto) => dto.nationality === 'jordan')
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? toLatinDigits(value).replace(/\s/g, '').toUpperCase()
      : value,
  )
  @Matches(/^\d{10}$/, { message: 'الرقم الوطني يتكون من 10 أرقام' })
  nationalId?: string;

  @ValidateIf((dto: StudentNatIdProfileDto) => dto.nationality !== 'jordan')
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? toLatinDigits(value).replace(/\s/g, '').toUpperCase()
      : value,
  )
  @Matches(/^[A-Z0-9]{5,20}$/, { message: 'رقم جواز السفر غير صالح' })
  passportNumber?: string;
}

export class StudentProfileDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @Matches(/\p{L}.*\p{L}/u, { message: 'أدخل اسمًا صحيحًا' })
  @IsString({ message: 'اسم الطالب مطلوب' })
  @IsNotEmpty({ message: 'اسم الطالب مطلوب' })
  @MaxLength(100, { message: 'الاسم طويل جدًا' })
  fullName!: string;

  @IsISO8601({ strict: true }, { message: 'تاريخ الميلاد غير صالح' })
  dateOfBirth!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? cleanPhone(value) || undefined : value,
  )
  @IsOptional()
  @Matches(PHONE, { message: PHONE_ERROR })
  studentPhone?: string;

  @IsOptional()
  @IsString({ message: 'اسم المدرسة غير صالح' })
  @MaxLength(150, { message: 'اسم المدرسة طويل جدًا' })
  school?: string;
}

export class editStudentProfile {
  @IsDefined({ message: 'بيانات الهوية مطلوبة' })
  @ValidateNested()
  @Type(() => StudentNatIdProfileDto)
  studentNatId!: StudentNatIdProfileDto;

  @IsDefined({ message: 'بيانات الطالب مطلوبة' })
  @ValidateNested()
  @Type(() => StudentProfileDto)
  Students!: StudentProfileDto;
}
