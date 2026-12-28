-- DropForeignKey
ALTER TABLE "SpecialCaseNotes" DROP CONSTRAINT "SpecialCaseNotes_studentId_fkey";

-- AlterTable
ALTER TABLE "Students" ADD COLUMN     "specialCaseNotes" TEXT;

-- Preserve existing notes by combining each student's notes into the attribute.
UPDATE "Students" AS student
SET "specialCaseNotes" = notes."notes"
FROM (
    SELECT "studentId", string_agg("note", E'\n' ORDER BY "createdAt", "id") AS "notes"
    FROM "SpecialCaseNotes"
    GROUP BY "studentId"
) AS notes
WHERE student."id" = notes."studentId";

-- DropTable
DROP TABLE "SpecialCaseNotes";
