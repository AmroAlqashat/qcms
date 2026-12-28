/*
  Warnings:

  - You are about to drop the column `createdById` on the `GuardianStudentLinks` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "TermRegistrations" DROP CONSTRAINT "TermRegistrations_termId_fkey";

-- AlterTable
ALTER TABLE "GuardianStudentLinks" DROP COLUMN "createdById";

-- AddForeignKey
ALTER TABLE "TermRegistrations" ADD CONSTRAINT "TermRegistrations_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Terms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
