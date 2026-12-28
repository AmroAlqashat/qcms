import { ConflictException } from '@nestjs/common';
import { Prisma } from './generated/client';

// Serializable transactions fail with P2034 when two requests collide.
export function rethrowWriteConflict(error: unknown): never {
  if (
    (error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2034') ||
    // A collision on commit comes straight from the database adapter.
    (error instanceof Error && error.message === 'TransactionWriteConflict')
  )
    throw new ConflictException('حدث تعارض أثناء الحفظ، حاول مرة أخرى');
  throw error;
}
