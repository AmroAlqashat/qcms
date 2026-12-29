import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class RejectRegistrationDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'اكتب سبب الرفض' })
  @IsNotEmpty({ message: 'اكتب سبب الرفض' })
  @MaxLength(500, { message: 'سبب الرفض طويل جدًا' })
  rejectionReason!: string;
}
