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

export class StudentNatIdProfileDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsIn(NATIONALITY_VALUES, { message: 'الجنسية غير صالحة' })
  nationality!: string;

  @ValidateIf((dto: StudentNatIdProfileDto) => dto.nationality === 'jordan')
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? toLatinDigits(value).replace(/\s/g, '') : value,
  )
  @Matches(/^\d{1,20}$/, { message: 'أدخل الرقم الوطني بالأرقام فقط' })
  nationalId?: string;

  @ValidateIf((dto: StudentNatIdProfileDto) => dto.nationality !== 'jordan')
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? toLatinDigits(value).replace(/\s/g, '') : value,
  )
  @Matches(/^\S{1,50}$/, { message: 'أدخل رقم جواز السفر' })
  passportNumber?: string;
}

export class StudentProfileDto {
  @IsString({ message: 'اسم الطالب مطلوب' })
  @IsNotEmpty({ message: 'اسم الطالب مطلوب' })
  @MaxLength(100, { message: 'الاسم طويل جدًا' })
  fullName!: string;

  @IsISO8601({ strict: true }, { message: 'تاريخ الميلاد غير صالح' })
  dateOfBirth!: string;

  @IsOptional()
  @IsString({ message: 'رقم الهاتف غير صالح' })
  @MaxLength(20, { message: 'رقم الهاتف طويل جدًا' })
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
