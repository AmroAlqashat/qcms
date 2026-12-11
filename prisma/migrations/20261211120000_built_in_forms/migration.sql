-- CreateEnum
CREATE TYPE "BuiltInFormPurpose" AS ENUM ('STUDENT_REGISTRATION');

-- AlterTable
ALTER TABLE "Forms" ADD COLUMN     "builtInType" "BuiltInFormPurpose";

-- AlterTable
ALTER TABLE "TermRegistrations" ADD COLUMN     "formAnswers" JSONB NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Forms_builtInType_key" ON "Forms"("builtInType");
