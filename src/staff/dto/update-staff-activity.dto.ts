import { Transform } from 'class-transformer';
import { ArrayUnique, IsArray, IsOptional, IsUUID } from 'class-validator';

export class UpdateStaffActivitiesDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }): unknown[] => {
    if (value === undefined) return [];
    if (Array.isArray(value)) {
      return Array.from(value, (item: unknown) => item);
    }
    return [value];
  })
  @IsArray()
  @ArrayUnique({ message: 'لا يمكن اختيار النشاط أكثر من مرة' })
  @IsUUID(undefined, {
    each: true,
    message: 'أحد الأنشطة المحددة غير صالح',
  })
  activityIds!: string[];
}
