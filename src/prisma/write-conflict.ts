import { ConflictException } from '@nestjs/common';
import { Prisma } from './generated/client';

// Serializable transactions fail with P2034 when two requests collide.
export function rethrowWriteConflict(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2034'
  )
    throw new ConflictException('حدث تعارض أثناء الحفظ، حاول مرة أخرى');
  throw error;
}
