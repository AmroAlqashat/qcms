import { IsDateString, Matches } from 'class-validator';

export class EditTermDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'تاريخ البداية غير صالح' })
  @IsDateString(
    { strict: true, strictSeparator: true },
    { message: 'تاريخ البداية غير صالح' },
  )
  startDate!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'تاريخ النهاية غير صالح' })
  @IsDateString(
    { strict: true, strictSeparator: true },
    { message: 'تاريخ النهاية غير صالح' },
  )
  endDate!: string;
}
