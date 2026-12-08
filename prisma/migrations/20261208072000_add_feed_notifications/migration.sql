-- AlterTable
ALTER TABLE "NotificationQueue"
ADD COLUMN "recipientGuestId" TEXT,
ADD COLUMN "actorGuestId" TEXT,
ADD COLUMN "commentId" TEXT,
ADD COLUMN "readAt" TIMESTAMP(3);

-- Clean up any dangling postId references before adding the foreign key
UPDATE "NotificationQueue"
SET "postId" = NULL
WHERE "postId" IS NOT NULL
  AND "postId" NOT IN (SELECT "id" FROM "Post");

-- CreateIndex
CREATE INDEX "NotificationQueue_familyId_readAt_createdAt_idx" ON "NotificationQueue"("familyId", "readAt", "createdAt");

-- CreateIndex
CREATE INDEX "NotificationQueue_recipientGuestId_readAt_createdAt_idx" ON "NotificationQueue"("recipientGuestId", "readAt", "createdAt");

-- CreateIndex
CREATE INDEX "NotificationQueue_postId_kind_actorGuestId_idx" ON "NotificationQueue"("postId", "kind", "actorGuestId");

-- CreateIndex
CREATE INDEX "NotificationQueue_commentId_idx" ON "NotificationQueue"("commentId");

-- AddForeignKey
ALTER TABLE "NotificationQueue" ADD CONSTRAINT "NotificationQueue_recipientGuestId_fkey" FOREIGN KEY ("recipientGuestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationQueue" ADD CONSTRAINT "NotificationQueue_actorGuestId_fkey" FOREIGN KEY ("actorGuestId") REFERENCES "Guest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationQueue" ADD CONSTRAINT "NotificationQueue_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationQueue" ADD CONSTRAINT "NotificationQueue_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "Comment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
