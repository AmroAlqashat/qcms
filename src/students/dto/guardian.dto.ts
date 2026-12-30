import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { cleanPhone, PHONE, PHONE_ERROR } from '../../common/phone';

export class GuardianDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @Matches(/\p{L}.*\p{L}/u, { message: 'أدخل اسمًا صحيحًا' })
  @IsString({ message: 'اسم ولي الأمر مطلوب' })
  @IsNotEmpty({ message: 'اسم ولي الأمر مطلوب' })
  @MaxLength(100, { message: 'الاسم طويل جدًا' })
  fullName!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? cleanPhone(value) : value,
  )
  @Matches(PHONE, { message: PHONE_ERROR })
  primaryPhone!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? cleanPhone(value) || undefined : value,
  )
  @IsOptional()
  @Matches(PHONE, { message: PHONE_ERROR })
  secondaryPhone?: string;

  // Sent after the staff confirms linking the guardian who has this phone.
  @IsOptional()
  @IsUUID(undefined, { message: 'معرّف ولي الأمر غير صالح' })
  linkGuardianId?: string;
}
