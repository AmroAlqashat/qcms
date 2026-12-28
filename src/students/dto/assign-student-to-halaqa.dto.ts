import { IsUUID } from 'class-validator';

export class AssignStudentToHalaqa {
  @IsUUID(undefined, { message: 'اختر طالبًا صالحًا' })
  studentId: string;

  @IsUUID(undefined, { message: 'اختر حلقة صالحة' })
  halaqaId: string;
}
