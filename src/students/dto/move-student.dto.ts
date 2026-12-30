import { IsUUID } from 'class-validator';

export class moveStudent {
  @IsUUID(undefined, { message: 'اختر حلقة صالحة' })
  oldHalaqaId: string;

  @IsUUID(undefined, { message: 'اختر حلقة صالحة' })
  newHalaqaId: string;
}
