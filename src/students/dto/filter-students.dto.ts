import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class FilteredStudentsDto {
  @IsOptional()
  @IsIn(['active', 'inactive'], { message: 'حالة الطالب غير صالحة' })
  status?: 'active' | 'inactive';

  @IsOptional()
  @MaxLength(100, { message: 'يجب ألا يتجاوز خانة البحث 100 حرف' })
  searchField?: string;

  // Empty means every halaqa.
  @IsOptional()
  @IsString()
  halaqaId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;
}
