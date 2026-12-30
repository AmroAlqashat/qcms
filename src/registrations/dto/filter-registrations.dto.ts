import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, MaxLength, Min } from 'class-validator';
import { RegistrationStatus } from '../../prisma/generated/client';

export class FilteredRegistrationsDto {
  @IsOptional()
  @IsEnum(RegistrationStatus, { message: 'حالة الطلب غير صالحة' })
  status?: RegistrationStatus = RegistrationStatus.PENDING;

  @IsOptional()
  @MaxLength(100, { message: 'يجب ألا يتجاوز خانة البحث 100 حرف' })
  searchField?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;
}
