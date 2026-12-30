import { Transform } from 'class-transformer';
import {
  Length,
  Matches,
  IsString,
  ArrayUnique,
  IsArray,
  IsUUID,
  ValidateIf,
} from 'class-validator';
import { cleanPhone, PHONE, PHONE_ERROR } from '../../common/phone';
import { FormAnswers } from '../../forms/dto/form-answers.decorator';

export class RegisterActivityDto {
  @IsUUID(undefined, { message: 'اختر طالبًا صالحًا' })
  studentId!: string;

  @FormAnswers()
  formAnswers!: Record<string, unknown>;
}
function trimText({ value }: { value: unknown }) {
  return typeof value === 'string' ? value.trim() : value;
}

export class ReturningGuestDto {
  @IsUUID(undefined, { message: 'اختر ضيفًا من القائمة' })
  guestId!: string;

  @FormAnswers()
  formAnswers!: Record<string, unknown>;
}

export class RegisterGuestDto {
  @Transform(trimText)
  @Matches(/\p{L}.*\p{L}/u, { message: 'أدخل اسمًا صحيحًا' })
  @IsString({ message: 'اسم الضيف مطلوب' })
  @Length(1, 150, { message: 'أدخل اسم الضيف بحد أقصى 150 حرفًا' })
  fullName!: string;

  @Transform(trimText)
  @Matches(/\p{L}.*\p{L}/u, { message: 'أدخل اسمًا صحيحًا' })
  @IsString({ message: 'اسم ولي الأمر مطلوب' })
  @Length(1, 150, { message: 'أدخل اسم ولي الأمر بحد أقصى 150 حرفًا' })
  guardianName!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? cleanPhone(value) : value,
  )
  @Matches(PHONE, { message: PHONE_ERROR })
  guardianPhone!: string;

  @FormAnswers()
  formAnswers!: Record<string, unknown>;
}

export class ActivityAttendanceDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? [value] : value,
  )
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true, message: 'معرّف الطالب غير صالح' })
  present?: string[];
  @IsUUID(undefined, { each: true, message: 'قائمة المشاركين غير صالحة' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? [value] : value,
  )
  @IsArray()
  @ArrayUnique()
  roster!: string[];
}
