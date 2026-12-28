import { IsDateString, IsOptional, Matches } from 'class-validator';

export class FilteredAttendanceSummaryDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'تاريخ البداية غير صالح' })
  @IsDateString(
    { strict: true, strictSeparator: true },
    { message: 'تاريخ البداية غير صالح' },
  )
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'تاريخ النهاية غير صالح' })
  @IsDateString(
    { strict: true, strictSeparator: true },
    { message: 'تاريخ النهاية غير صالح' },
  )
  to?: string;
}
