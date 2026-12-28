import { IsDateString, IsOptional, Matches } from 'class-validator';

export class FilteredAttendanceDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'التاريخ غير صالح' })
  @IsDateString(
    { strict: true, strictSeparator: true },
    { message: 'التاريخ غير صالح' },
  )
  date?: string;
}
