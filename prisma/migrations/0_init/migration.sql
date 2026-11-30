-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Family" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "isRehearsalDinnerInvited" BOOLEAN NOT NULL DEFAULT false,
    "persianTime" BOOLEAN NOT NULL DEFAULT false,
    "hasLoggedIn" BOOLEAN NOT NULL DEFAULT false,
    "passwordUpdatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Family_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Guest" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "title" TEXT,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phoneNumber" TEXT,
    "isAttendingWelcome" BOOLEAN,
    "isAttendingRehearsalDinner" BOOLEAN,
    "isAttendingWedding" BOOLEAN,
    "predictedIsAttendingWelcome" BOOLEAN,
    "predictedIsAttendingRehearsalDinner" BOOLEAN,
    "predictedIsAttendingWedding" BOOLEAN,
    "dietaryRestrictions" TEXT,
    "arrivalFlightNumber" TEXT,
    "arrivalDate" TEXT,
    "departureFlightNumber" TEXT,
    "departureDate" TEXT,
    "hotelName" TEXT,
    "songRequests" TEXT,
    "excludeFromSeating" BOOLEAN NOT NULL DEFAULT false,
    "seatRequirement" TEXT,
    "seatingWeight" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Guest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SmsMessage" (
    "id" TEXT NOT NULL,
    "fromPhone" TEXT NOT NULL,
    "toPhone" TEXT,
    "body" TEXT NOT NULL,
    "messageSid" TEXT,
    "guestId" TEXT,
    "familyId" TEXT,
    "rawPayload" TEXT,
    "phoneKey" TEXT NOT NULL DEFAULT '',
    "direction" TEXT NOT NULL DEFAULT 'inbound',
    "status" TEXT,
    "errorCode" INTEGER,
    "sentByName" TEXT,
    "broadcastId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SmsMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SmsThread" (
    "phoneKey" TEXT NOT NULL,
    "lastReadAt" TIMESTAMP(3),
    "dismissedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SmsThread_pkey" PRIMARY KEY ("phoneKey")
);

-- CreateTable
CREATE TABLE "SmsBroadcast" (
    "id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "recipientCount" INTEGER NOT NULL DEFAULT 0,
    "sentByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SmsBroadcast_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "familyId" TEXT,
    "actorType" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "details" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushSubscription" (
    "id" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SeatingGroup" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT,
    "affinity" INTEGER NOT NULL DEFAULT 1,
    "seatingWeight" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SeatingGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SeatingGroupMember" (
    "groupId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,

    CONSTRAINT "SeatingGroupMember_pkey" PRIMARY KEY ("groupId","guestId")
);

-- CreateTable
CREATE TABLE "SeatingLink" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "aGroupId" TEXT,
    "aFamilyId" TEXT,
    "aGuestId" TEXT,
    "bGroupId" TEXT,
    "bFamilyId" TEXT,
    "bGuestId" TEXT,
    "affinity" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SeatingLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuestRelationship" (
    "id" TEXT NOT NULL,
    "guestAId" TEXT NOT NULL,
    "guestBId" TEXT NOT NULL,
    "affinity" INTEGER,
    "constraint" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuestRelationship_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SeatingSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "config" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SeatingSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SeatingPlan" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "params" JSONB,
    "score" DOUBLE PRECISION,
    "lowerBound" DOUBLE PRECISION,
    "parentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SeatingPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SeatAssignment" (
    "planId" TEXT NOT NULL,
    "seatKey" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "isLocked" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "SeatAssignment_pkey" PRIMARY KEY ("planId","seatKey")
);

-- CreateTable
CREATE TABLE "ItineraryEntry" (
    "id" TEXT NOT NULL,
    "parentId" TEXT,
    "date" TEXT,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "location" TEXT,
    "locationUrl" TEXT,
    "dressCode" TEXT,
    "audience" TEXT NOT NULL DEFAULT 'GUESTS',
    "rsvpEvent" TEXT,
    "persianTimeMinutes" INTEGER NOT NULL DEFAULT 0,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ItineraryEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItineraryGroup" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rsvpEvent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ItineraryGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItineraryGroupMember" (
    "groupId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,

    CONSTRAINT "ItineraryGroupMember_pkey" PRIMARY KEY ("groupId","guestId")
);

-- CreateTable
CREATE TABLE "ItineraryEntryGroup" (
    "entryId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,

    CONSTRAINT "ItineraryEntryGroup_pkey" PRIMARY KEY ("entryId","groupId")
);

-- CreateTable
CREATE TABLE "ItineraryEntryGuest" (
    "entryId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,

    CONSTRAINT "ItineraryEntryGuest_pkey" PRIMARY KEY ("entryId","guestId")
);

-- CreateTable
CREATE TABLE "Visitor" (
    "id" TEXT NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "userAgent" TEXT,
    "deviceType" TEXT,
    "os" TEXT,
    "browser" TEXT,
    "ip" TEXT,
    "city" TEXT,
    "region" TEXT,
    "country" TEXT,
    "timezone" TEXT,
    "language" TEXT,
    "screen" TEXT,

    CONSTRAINT "Visitor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitorFamily" (
    "visitorId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "via" TEXT NOT NULL,
    "firstLinkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitorFamily_pkey" PRIMARY KEY ("visitorId","familyId")
);

-- CreateTable
CREATE TABLE "PageView" (
    "id" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "familyId" TEXT,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "path" TEXT NOT NULL,
    "search" TEXT,
    "title" TEXT,
    "referrer" TEXT,
    "viewport" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "activeMs" INTEGER,
    "maxScrollPct" INTEGER,

    CONSTRAINT "PageView_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalyticsEvent" (
    "id" TEXT NOT NULL,
    "visitorId" TEXT,
    "sessionId" TEXT,
    "pageViewId" TEXT,
    "familyId" TEXT,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "type" TEXT NOT NULL,
    "path" TEXT,
    "label" TEXT,
    "data" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnalyticsEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Family_password_key" ON "Family"("password");

-- CreateIndex
CREATE UNIQUE INDEX "SmsMessage_messageSid_key" ON "SmsMessage"("messageSid");

-- CreateIndex
CREATE INDEX "SmsMessage_fromPhone_idx" ON "SmsMessage"("fromPhone");

-- CreateIndex
CREATE INDEX "SmsMessage_createdAt_idx" ON "SmsMessage"("createdAt");

-- CreateIndex
CREATE INDEX "SmsMessage_guestId_idx" ON "SmsMessage"("guestId");

-- CreateIndex
CREATE INDEX "SmsMessage_familyId_idx" ON "SmsMessage"("familyId");

-- CreateIndex
CREATE INDEX "SmsMessage_phoneKey_createdAt_idx" ON "SmsMessage"("phoneKey", "createdAt");

-- CreateIndex
CREATE INDEX "SmsMessage_broadcastId_idx" ON "SmsMessage"("broadcastId");

-- CreateIndex
CREATE INDEX "AuditEvent_createdAt_idx" ON "AuditEvent"("createdAt");

-- CreateIndex
CREATE INDEX "AuditEvent_familyId_idx" ON "AuditEvent"("familyId");

-- CreateIndex
CREATE INDEX "AuditEvent_eventType_idx" ON "AuditEvent"("eventType");

-- CreateIndex
CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");

-- CreateIndex
CREATE INDEX "PushSubscription_familyId_idx" ON "PushSubscription"("familyId");

-- CreateIndex
CREATE INDEX "SeatingGroupMember_guestId_idx" ON "SeatingGroupMember"("guestId");

-- CreateIndex
CREATE UNIQUE INDEX "SeatingLink_key_key" ON "SeatingLink"("key");

-- CreateIndex
CREATE INDEX "GuestRelationship_guestBId_idx" ON "GuestRelationship"("guestBId");

-- CreateIndex
CREATE UNIQUE INDEX "GuestRelationship_guestAId_guestBId_key" ON "GuestRelationship"("guestAId", "guestBId");

-- CreateIndex
CREATE INDEX "SeatAssignment_guestId_idx" ON "SeatAssignment"("guestId");

-- CreateIndex
CREATE UNIQUE INDEX "SeatAssignment_planId_guestId_key" ON "SeatAssignment"("planId", "guestId");

-- CreateIndex
CREATE INDEX "ItineraryEntry_parentId_idx" ON "ItineraryEntry"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "ItineraryGroup_name_key" ON "ItineraryGroup"("name");

-- CreateIndex
CREATE INDEX "ItineraryGroupMember_guestId_idx" ON "ItineraryGroupMember"("guestId");

-- CreateIndex
CREATE INDEX "ItineraryEntryGroup_groupId_idx" ON "ItineraryEntryGroup"("groupId");

-- CreateIndex
CREATE INDEX "ItineraryEntryGuest_guestId_idx" ON "ItineraryEntryGuest"("guestId");

-- CreateIndex
CREATE INDEX "Visitor_lastSeenAt_idx" ON "Visitor"("lastSeenAt");

-- CreateIndex
CREATE INDEX "VisitorFamily_familyId_idx" ON "VisitorFamily"("familyId");

-- CreateIndex
CREATE INDEX "PageView_visitorId_startedAt_idx" ON "PageView"("visitorId", "startedAt");

-- CreateIndex
CREATE INDEX "PageView_familyId_startedAt_idx" ON "PageView"("familyId", "startedAt");

-- CreateIndex
CREATE INDEX "PageView_startedAt_idx" ON "PageView"("startedAt");

-- CreateIndex
CREATE INDEX "PageView_sessionId_idx" ON "PageView"("sessionId");

-- CreateIndex
CREATE INDEX "AnalyticsEvent_visitorId_createdAt_idx" ON "AnalyticsEvent"("visitorId", "createdAt");

-- CreateIndex
CREATE INDEX "AnalyticsEvent_familyId_createdAt_idx" ON "AnalyticsEvent"("familyId", "createdAt");

-- CreateIndex
CREATE INDEX "AnalyticsEvent_type_createdAt_idx" ON "AnalyticsEvent"("type", "createdAt");

-- CreateIndex
CREATE INDEX "AnalyticsEvent_createdAt_idx" ON "AnalyticsEvent"("createdAt");

-- AddForeignKey
ALTER TABLE "Guest" ADD CONSTRAINT "Guest_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsMessage" ADD CONSTRAINT "SmsMessage_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsMessage" ADD CONSTRAINT "SmsMessage_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsMessage" ADD CONSTRAINT "SmsMessage_broadcastId_fkey" FOREIGN KEY ("broadcastId") REFERENCES "SmsBroadcast"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeatingGroupMember" ADD CONSTRAINT "SeatingGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "SeatingGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeatingGroupMember" ADD CONSTRAINT "SeatingGroupMember_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeatingLink" ADD CONSTRAINT "SeatingLink_aGroupId_fkey" FOREIGN KEY ("aGroupId") REFERENCES "SeatingGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeatingLink" ADD CONSTRAINT "SeatingLink_aFamilyId_fkey" FOREIGN KEY ("aFamilyId") REFERENCES "Family"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeatingLink" ADD CONSTRAINT "SeatingLink_aGuestId_fkey" FOREIGN KEY ("aGuestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeatingLink" ADD CONSTRAINT "SeatingLink_bGroupId_fkey" FOREIGN KEY ("bGroupId") REFERENCES "SeatingGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeatingLink" ADD CONSTRAINT "SeatingLink_bFamilyId_fkey" FOREIGN KEY ("bFamilyId") REFERENCES "Family"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeatingLink" ADD CONSTRAINT "SeatingLink_bGuestId_fkey" FOREIGN KEY ("bGuestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestRelationship" ADD CONSTRAINT "GuestRelationship_guestAId_fkey" FOREIGN KEY ("guestAId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestRelationship" ADD CONSTRAINT "GuestRelationship_guestBId_fkey" FOREIGN KEY ("guestBId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeatingPlan" ADD CONSTRAINT "SeatingPlan_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "SeatingPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeatAssignment" ADD CONSTRAINT "SeatAssignment_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SeatingPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeatAssignment" ADD CONSTRAINT "SeatAssignment_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItineraryEntry" ADD CONSTRAINT "ItineraryEntry_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "ItineraryEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItineraryGroupMember" ADD CONSTRAINT "ItineraryGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ItineraryGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItineraryGroupMember" ADD CONSTRAINT "ItineraryGroupMember_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItineraryEntryGroup" ADD CONSTRAINT "ItineraryEntryGroup_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "ItineraryEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItineraryEntryGroup" ADD CONSTRAINT "ItineraryEntryGroup_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ItineraryGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItineraryEntryGuest" ADD CONSTRAINT "ItineraryEntryGuest_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "ItineraryEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItineraryEntryGuest" ADD CONSTRAINT "ItineraryEntryGuest_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitorFamily" ADD CONSTRAINT "VisitorFamily_visitorId_fkey" FOREIGN KEY ("visitorId") REFERENCES "Visitor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitorFamily" ADD CONSTRAINT "VisitorFamily_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PageView" ADD CONSTRAINT "PageView_visitorId_fkey" FOREIGN KEY ("visitorId") REFERENCES "Visitor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PageView" ADD CONSTRAINT "PageView_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalyticsEvent" ADD CONSTRAINT "AnalyticsEvent_visitorId_fkey" FOREIGN KEY ("visitorId") REFERENCES "Visitor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalyticsEvent" ADD CONSTRAINT "AnalyticsEvent_pageViewId_fkey" FOREIGN KEY ("pageViewId") REFERENCES "PageView"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalyticsEvent" ADD CONSTRAINT "AnalyticsEvent_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE SET NULL ON UPDATE CASCADE;

