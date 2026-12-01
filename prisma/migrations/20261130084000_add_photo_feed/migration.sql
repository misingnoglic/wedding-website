CREATE EXTENSION IF NOT EXISTS vector;

-- AlterTable
ALTER TABLE "Family" ADD COLUMN     "defaultOriginalQuality" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "notifyAdminAlerts" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyAnnouncements" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyComments" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyGuestIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "notifyPromptCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "notifyPromptLastAt" TIMESTAMP(3),
ADD COLUMN     "notifyPushEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifySmsEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "notifyTags" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Guest" ADD COLUMN     "profileMediaId" TEXT;

-- AlterTable
ALTER TABLE "PushSubscription" ADD COLUMN     "deviceLabel" TEXT;

-- CreateTable
CREATE TABLE "Post" (
    "id" TEXT NOT NULL,
    "postedByGuestId" TEXT NOT NULL,
    "caption" TEXT,
    "event" TEXT,
    "isProfessional" BOOLEAN NOT NULL DEFAULT false,
    "photographerCredit" TEXT,
    "pinnedAt" TIMESTAMP(3),
    "hiddenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Post_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Media" (
    "id" TEXT NOT NULL,
    "postId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'photo',
    "r2OriginalKey" TEXT,
    "r2FullKey" TEXT,
    "r2DisplayKey" TEXT,
    "r2ThumbKey" TEXT,
    "contentHash" TEXT,
    "originalFilename" TEXT,
    "mimeType" TEXT,
    "fileSizeBytes" INTEGER,
    "takenAt" TIMESTAMP(3),
    "width" INTEGER,
    "height" INTEGER,
    "durationSec" DOUBLE PRECISION,
    "wasShrunk" BOOLEAN NOT NULL DEFAULT false,
    "muxUploadId" TEXT,
    "muxAssetId" TEXT,
    "muxPlaybackId" TEXT,
    "muxStatus" TEXT,
    "faceStatus" TEXT NOT NULL DEFAULT 'waiting',
    "faceAttempts" INTEGER NOT NULL DEFAULT 0,
    "faceLastError" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Media_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Face" (
    "id" TEXT NOT NULL,
    "mediaId" TEXT NOT NULL,
    "boxX" DOUBLE PRECISION NOT NULL,
    "boxY" DOUBLE PRECISION NOT NULL,
    "boxW" DOUBLE PRECISION NOT NULL,
    "boxH" DOUBLE PRECISION NOT NULL,
    "landmarks" JSONB,
    "detScore" DOUBLE PRECISION NOT NULL,
    "qualityScore" DOUBLE PRECISION NOT NULL,
    "qualityReason" TEXT,
    "modelName" TEXT NOT NULL,
    "embedding" vector(512),
    "groupId" TEXT,
    "state" TEXT NOT NULL DEFAULT 'grouped',
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Face_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FaceGroup" (
    "id" TEXT NOT NULL,
    "guestId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'person',
    "faceCount" INTEGER NOT NULL DEFAULT 0,
    "confirmedCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FaceGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tag" (
    "id" TEXT NOT NULL,
    "mediaId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "faceId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "createdByGuestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FaceDecline" (
    "faceId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FaceDecline_pkey" PRIMARY KEY ("faceId","guestId")
);

-- CreateTable
CREATE TABLE "Like" (
    "postId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Like_pkey" PRIMARY KEY ("postId","guestId")
);

-- CreateTable
CREATE TABLE "Comment" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "hiddenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Comment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FaceSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "groupingCutoff" DOUBLE PRECISION NOT NULL DEFAULT 0.62,
    "autoTagCutoff" DOUBLE PRECISION NOT NULL DEFAULT 0.52,
    "askBandTop" DOUBLE PRECISION NOT NULL DEFAULT 0.58,
    "confirmationsNeeded" INTEGER NOT NULL DEFAULT 3,
    "maxPeopleAskedPerUpload" INTEGER NOT NULL DEFAULT 5,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FaceSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationQueue" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "postId" TEXT,
    "mediaId" TEXT,
    "guestName" TEXT,
    "message" TEXT,
    "sentPushAt" TIMESTAMP(3),
    "sentSmsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationQueue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Post_createdAt_idx" ON "Post"("createdAt");

-- CreateIndex
CREATE INDEX "Post_pinnedAt_idx" ON "Post"("pinnedAt");

-- CreateIndex
CREATE INDEX "Post_postedByGuestId_idx" ON "Post"("postedByGuestId");

-- CreateIndex
CREATE INDEX "Post_event_idx" ON "Post"("event");

-- CreateIndex
CREATE UNIQUE INDEX "Media_muxUploadId_key" ON "Media"("muxUploadId");

-- CreateIndex
CREATE UNIQUE INDEX "Media_muxAssetId_key" ON "Media"("muxAssetId");

-- CreateIndex
CREATE INDEX "Media_postId_sortOrder_idx" ON "Media"("postId", "sortOrder");

-- CreateIndex
CREATE INDEX "Media_kind_createdAt_idx" ON "Media"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "Media_faceStatus_updatedAt_idx" ON "Media"("faceStatus", "updatedAt");

-- CreateIndex
CREATE INDEX "Media_contentHash_idx" ON "Media"("contentHash");

-- CreateIndex
CREATE INDEX "Face_mediaId_idx" ON "Face"("mediaId");

-- CreateIndex
CREATE INDEX "Face_groupId_idx" ON "Face"("groupId");

-- CreateIndex
CREATE INDEX "Face_state_idx" ON "Face"("state");

-- CreateIndex
CREATE INDEX "Face_modelName_idx" ON "Face"("modelName");

-- CreateIndex
CREATE INDEX "FaceGroup_guestId_idx" ON "FaceGroup"("guestId");

-- CreateIndex
CREATE INDEX "FaceGroup_kind_faceCount_idx" ON "FaceGroup"("kind", "faceCount");

-- CreateIndex
CREATE INDEX "Tag_guestId_createdAt_idx" ON "Tag"("guestId", "createdAt");

-- CreateIndex
CREATE INDEX "Tag_faceId_idx" ON "Tag"("faceId");

-- CreateIndex
CREATE UNIQUE INDEX "Tag_mediaId_guestId_key" ON "Tag"("mediaId", "guestId");

-- CreateIndex
CREATE INDEX "FaceDecline_guestId_idx" ON "FaceDecline"("guestId");

-- CreateIndex
CREATE INDEX "Comment_postId_createdAt_idx" ON "Comment"("postId", "createdAt");

-- CreateIndex
CREATE INDEX "NotificationQueue_familyId_createdAt_idx" ON "NotificationQueue"("familyId", "createdAt");

-- CreateIndex
CREATE INDEX "NotificationQueue_sentPushAt_idx" ON "NotificationQueue"("sentPushAt");

-- CreateIndex
CREATE INDEX "NotificationQueue_sentSmsAt_idx" ON "NotificationQueue"("sentSmsAt");

-- CreateIndex
CREATE UNIQUE INDEX "Guest_profileMediaId_key" ON "Guest"("profileMediaId");

-- AddForeignKey
ALTER TABLE "Guest" ADD CONSTRAINT "Guest_profileMediaId_fkey" FOREIGN KEY ("profileMediaId") REFERENCES "Media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_postedByGuestId_fkey" FOREIGN KEY ("postedByGuestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Media" ADD CONSTRAINT "Media_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Face" ADD CONSTRAINT "Face_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Face" ADD CONSTRAINT "Face_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "FaceGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceGroup" ADD CONSTRAINT "FaceGroup_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tag" ADD CONSTRAINT "Tag_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tag" ADD CONSTRAINT "Tag_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tag" ADD CONSTRAINT "Tag_faceId_fkey" FOREIGN KEY ("faceId") REFERENCES "Face"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tag" ADD CONSTRAINT "Tag_createdByGuestId_fkey" FOREIGN KEY ("createdByGuestId") REFERENCES "Guest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceDecline" ADD CONSTRAINT "FaceDecline_faceId_fkey" FOREIGN KEY ("faceId") REFERENCES "Face"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceDecline" ADD CONSTRAINT "FaceDecline_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Like" ADD CONSTRAINT "Like_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Like" ADD CONSTRAINT "Like_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationQueue" ADD CONSTRAINT "NotificationQueue_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE CASCADE ON UPDATE CASCADE;

