import { IsString, MaxLength } from 'class-validator';

export class SpecialCaseNotesDto {
  @IsString({ message: 'الملاحظات غير صالحة' })
  @MaxLength(5000, { message: 'الملاحظات طويلة جدًا' })
  specialCaseNotes!: string;
}
