import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, Matches } from 'class-validator';

export class CreateDelegateDto {
  // Each choice is "<action>:<activity or halaqa id>".
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? [value] : (value ?? []),
  )
  @IsArray({ message: 'اختر ما يمكن للمساعد فعله' })
  @ArrayMaxSize(200, { message: 'عدد العناصر المختارة كبير جدًا' })
  @Matches(/^[A-Z_]+:[\w-]+$/, { each: true, message: 'الاختيار غير صالح' })
  // Last, so it is the message shown when nothing is chosen.
  @ArrayMinSize(1, { message: 'اختر عنصرًا واحدًا على الأقل' })
  targets!: string[];
}
