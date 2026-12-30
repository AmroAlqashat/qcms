import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';

// The reason is required only for a student already in the system.
export class RejectRegistrationDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsOptional()
  @IsString({ message: 'اكتب سبب الرفض' })
  @MaxLength(500, { message: 'سبب الرفض طويل جدًا' })
  rejectionReason?: string;
}
