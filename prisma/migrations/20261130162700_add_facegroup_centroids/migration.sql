-- AlterTable
ALTER TABLE "FaceGroup"
ADD COLUMN "centroid" vector(512),
ADD COLUMN "confirmedCentroid" vector(512);
