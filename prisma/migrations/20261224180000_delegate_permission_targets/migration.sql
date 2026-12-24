-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'DELEGATE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'DELEGATE_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'DELEGATE_SIGNED_OUT';
ALTER TYPE "AuditAction" ADD VALUE 'DELEGATE_EXPIRED';

-- AlterEnum
ALTER TYPE "AuditTarget" ADD VALUE 'DELEGATE';

-- DropForeignKey
ALTER TABLE "delegates" DROP CONSTRAINT "delegates_halaqaId_fkey";

-- DropIndex
DROP INDEX "delegatePermissions_delegateId_permissionId_scope_key";

-- AlterTable
ALTER TABLE "delegates" DROP COLUMN "halaqaId";

-- AlterTable
ALTER TABLE "delegatePermissions" ADD COLUMN     "activityId" TEXT,
ADD COLUMN     "halaqaId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "delegatePermissions_delegateId_permissionId_activityId_key" ON "delegatePermissions"("delegateId", "permissionId", "activityId");

-- CreateIndex
CREATE UNIQUE INDEX "delegatePermissions_delegateId_permissionId_halaqaId_key" ON "delegatePermissions"("delegateId", "permissionId", "halaqaId");

-- AddForeignKey
ALTER TABLE "delegatePermissions" ADD CONSTRAINT "delegatePermissions_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "Activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delegatePermissions" ADD CONSTRAINT "delegatePermissions_halaqaId_fkey" FOREIGN KEY ("halaqaId") REFERENCES "Halaqas"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A permission is given for one activity or one halaqa, never both or neither.
ALTER TABLE "delegatePermissions"
  ADD CONSTRAINT "delegatePermissions_exactly_one_target" CHECK (num_nonnulls("activityId","halaqaId") = 1);
