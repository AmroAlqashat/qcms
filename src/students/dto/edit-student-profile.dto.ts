import { Transform, Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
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
  @IsString()
  @IsIn(NATIONALITY_VALUES)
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
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  fullName!: string;

  @IsISO8601({ strict: true })
  dateOfBirth!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  studentPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  school?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  specialCaseNotes?: string;
}

export class StudentGuardianProfileDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  fullName!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  primaryPhone!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  secondaryPhone?: string;
}

export class editStudentProfile {
  @ValidateNested()
  @Type(() => StudentNatIdProfileDto)
  studentNatId!: StudentNatIdProfileDto;

  @ValidateNested()
  @Type(() => StudentProfileDto)
  Students!: StudentProfileDto;

  @IsArray()
  @ArrayUnique((guardian: StudentGuardianProfileDto) => guardian.primaryPhone)
  @ValidateNested({ each: true })
  @Type(() => StudentGuardianProfileDto)
  guardians!: StudentGuardianProfileDto[];
}
