-- Removed links would look active again once the columns are gone.
DELETE FROM "GuardianStudentLinks" WHERE "removedAt" IS NOT NULL;

-- AlterTable
ALTER TABLE "GuardianStudentLinks" DROP COLUMN "removedAt",
DROP COLUMN "removedById";

-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'STUDENT_UPDATED';
