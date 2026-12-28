-- CreateEnum
CREATE TYPE "StudentHalaqaAttendance" AS ENUM ('ABSENT', 'PRESENT', 'LATE', 'EXCUSED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'HALAQA_ATTENDANCE';
ALTER TYPE "AuditAction" ADD VALUE 'HALAQA_ATTENDANCE_EDITED';

-- CreateTable
CREATE TABLE "HalaqaAttendances" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "sessionDate" DATE NOT NULL,
    "status" "StudentHalaqaAttendance" NOT NULL,
    "attendedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedById" TEXT NOT NULL,

    CONSTRAINT "HalaqaAttendances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HalaqaAttendances_enrollmentId_sessionDate_key" ON "HalaqaAttendances"("enrollmentId", "sessionDate");

-- AddForeignKey
ALTER TABLE "HalaqaAttendances" ADD CONSTRAINT "HalaqaAttendances_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "Enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HalaqaAttendances" ADD CONSTRAINT "HalaqaAttendances_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "StaffMembers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
