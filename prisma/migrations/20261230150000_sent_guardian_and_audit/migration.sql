-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'TERM_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'ACTIVITY_PARTICIPANT_REMOVED';

-- AlterTable
ALTER TABLE "TermRegistrations" ADD COLUMN "sentGuardian" TEXT;
