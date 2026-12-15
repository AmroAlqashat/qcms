ALTER TABLE "StudentNatIds"
  ADD CONSTRAINT "check_nationalId_and_passport_depending_on_nationality" CHECK (
      "nationality" = 'jordan' AND ("nationalId" IS NOT NULL AND "passportNumber" IS NULL)
      OR
      "nationality" <> 'jordan' AND ("nationalId" IS NULL AND "passportNumber" IS NOT NULL)
     );

CREATE UNIQUE INDEX "UNIQUE_PASSPORT_AND_NATIONALITY_WHEN_NOT_JORDANIAN" 
  ON "StudentNatIds"("passportNumber", "nationality")
  WHERE "nationality" <> 'jordan';

CREATE UNIQUE INDEX "UNIQUE_NatId_WHEN_JORDANIAN" 
  ON "StudentNatIds"("nationalId")
  WHERE "nationality" = 'jordan';