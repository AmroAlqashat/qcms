-- Settings become one row per key (updated in place) instead of one row per change.
-- Keep the newest row of each key (the current value) and delete older ones,
-- so the unique index below can be created on databases that still have history.
DELETE FROM "Settings" s
USING (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY "key" ORDER BY "setAt" DESC, id DESC) AS rn
  FROM "Settings"
) old
WHERE s.id = old.id AND old.rn > 1;

-- CreateIndex
CREATE UNIQUE INDEX "Settings_key_key" ON "Settings"("key");
