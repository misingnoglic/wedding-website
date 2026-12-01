-- Align FaceSettings.groupingCutoff DB default with GroupingParams(grouping_cutoff=0.54)
ALTER TABLE "FaceSettings" ALTER COLUMN "groupingCutoff" SET DEFAULT 0.54;

UPDATE "FaceSettings"
SET "groupingCutoff" = 0.54, "updatedAt" = CURRENT_TIMESTAMP
WHERE id = 'default' AND "groupingCutoff" = 0.62;
