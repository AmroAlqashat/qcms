import { IsUUID } from 'class-validator';

export class moveStudent {
  @IsUUID(undefined, { message: 'اختر حلقة صالحًا' })
  oldHalaqaId: string;

  @IsUUID(undefined, { message: 'اختر حلقة صالحة' })
  newHalaqaId: string;
}
