-- DropForeignKey
ALTER TABLE "TermRegistrations" DROP CONSTRAINT "TermRegistrations_termId_fkey";

-- AlterTable
ALTER TABLE "TermRegistrations" ALTER COLUMN "termId" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "TermRegistrations" ADD CONSTRAINT "TermRegistrations_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Terms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
