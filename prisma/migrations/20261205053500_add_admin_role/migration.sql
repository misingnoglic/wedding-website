-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('NONE', 'READ_ONLY', 'FULL');

-- AlterTable: add adminRole, migrate existing admins to FULL, then drop isAdmin
ALTER TABLE "Family" ADD COLUMN "adminRole" "AdminRole" NOT NULL DEFAULT 'NONE';

UPDATE "Family" SET "adminRole" = 'FULL' WHERE "isAdmin" = true;

ALTER TABLE "Family" DROP COLUMN "isAdmin";
