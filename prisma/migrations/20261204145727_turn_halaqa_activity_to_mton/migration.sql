-- CreateTable
CREATE TABLE "HalaqaActivities" (
    "activityId" TEXT NOT NULL,
    "halaqaId" TEXT NOT NULL
);

-- Preserve the existing single-halaqa associations before removing the old column.
INSERT INTO "HalaqaActivities" ("activityId", "halaqaId")
SELECT "id", "halaqaId" FROM "Activities" WHERE "halaqaId" IS NOT NULL;

-- Derive the new flag from the activity's existing scope.
ALTER TABLE "Activities" ADD COLUMN "isCenterWide" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Activities" SET "isCenterWide" = ("level" = 'CENTER_WIDE');
ALTER TABLE "Activities" ALTER COLUMN "isCenterWide" DROP DEFAULT;

ALTER TABLE "Activities" DROP CONSTRAINT "Activities_halaqaId_fkey";
ALTER TABLE "Activities" DROP COLUMN "halaqaId";

-- CreateIndex
CREATE UNIQUE INDEX "HalaqaActivities_activityId_halaqaId_key" ON "HalaqaActivities"("activityId", "halaqaId");

-- AddForeignKey
ALTER TABLE "HalaqaActivities" ADD CONSTRAINT "HalaqaActivities_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "Activities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HalaqaActivities" ADD CONSTRAINT "HalaqaActivities_halaqaId_fkey" FOREIGN KEY ("halaqaId") REFERENCES "Halaqas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
