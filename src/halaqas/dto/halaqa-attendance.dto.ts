import {
  ArrayNotEmpty,
  IsArray,
  IsDateString,
  IsEnum,
  IsUUID,
  Matches,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { StudentHalaqaAttendance } from '../../prisma/generated/client';

class StudentAttendanceDto {
  @IsUUID(undefined, { message: 'معرّف الطالب غير صالح' })
  enrollmentId: string;

  @IsEnum(StudentHalaqaAttendance, { message: 'اختر حالة كل طالب' })
  status: StudentHalaqaAttendance;
}

export class HalaqaAttendanceDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'التاريخ غير صالح' })
  @IsDateString(
    { strict: true, strictSeparator: true },
    { message: 'التاريخ غير صالح' },
  )
  date: string;

  @IsArray({ message: 'قائمة الطلاب غير صالحة' })
  @ArrayNotEmpty({ message: 'لا يوجد طلاب في الحلقة' })
  @ValidateNested({ each: true })
  @Type(() => StudentAttendanceDto)
  students: StudentAttendanceDto[];
}
