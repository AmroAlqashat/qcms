import { IsIn, IsOptional, IsUUID } from 'class-validator';

export class AssignStudentToHalaqa {
  @IsUUID(undefined, { message: 'اختر طالبًا صالحًا' })
  studentId: string;

  @IsUUID(undefined, { message: 'اختر حلقة صالحة' })
  halaqaId: string;

  // The page to return to; without it, the pending students.
  @IsOptional()
  @IsIn(['student', 'halaqa'])
  from?: 'student' | 'halaqa';
}
