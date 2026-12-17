/*
  Warnings:

  - You are about to drop the column `nationalId` on the `Students` table. All the data in the column will be lost.
  - A unique constraint covering the columns `[studentNatId]` on the table `Students` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `studentNatId` to the `Students` table without a default value. This is not possible if the table is not empty.

*/
-- DropIndex
DROP INDEX "Students_nationalId_key";

-- AlterTable
ALTER TABLE "Students" DROP COLUMN "nationalId",
ADD COLUMN     "studentNatId" TEXT NOT NULL;

-- CreateTable
CREATE TABLE "StudentNatIds" (
    "id" TEXT NOT NULL,
    "nationalId" TEXT,
    "nationality" TEXT NOT NULL DEFAULT 'jordan',
    "passportNumber" TEXT,

    CONSTRAINT "StudentNatIds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Students_studentNatId_key" ON "Students"("studentNatId");

-- AddForeignKey
ALTER TABLE "Students" ADD CONSTRAINT "Students_studentNatId_fkey" FOREIGN KEY ("studentNatId") REFERENCES "StudentNatIds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
