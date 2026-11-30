-- AlterTable
ALTER TABLE "Guest" ADD COLUMN     "arrivalFlightId" TEXT,
ADD COLUMN     "departureFlightId" TEXT;

-- CreateTable
CREATE TABLE "Flight" (
    "id" TEXT NOT NULL,
    "flightNumber" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "origin" TEXT,
    "destination" TEXT,
    "apiDepartDate" TEXT,
    "apiDepartTime" TEXT,
    "apiArriveDate" TEXT,
    "apiArriveTime" TEXT,
    "operatingFlightNumber" TEXT,
    "apiSource" TEXT,
    "apiStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "apiCrossCheck" TEXT,
    "apiNote" TEXT,
    "apiCheckedAt" TIMESTAMP(3),
    "apiRaw" JSONB,
    "adminDepartTime" TEXT,
    "adminArriveDate" TEXT,
    "adminArriveTime" TEXT,
    "adminUpdatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Flight_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FlightReport" (
    "flightId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "departTime" TEXT NOT NULL,
    "arriveDate" TEXT,
    "arriveTime" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FlightReport_pkey" PRIMARY KEY ("flightId","guestId")
);

-- CreateIndex
CREATE INDEX "Flight_date_direction_idx" ON "Flight"("date", "direction");

-- CreateIndex
CREATE UNIQUE INDEX "Flight_flightNumber_date_direction_key" ON "Flight"("flightNumber", "date", "direction");

-- CreateIndex
CREATE INDEX "FlightReport_guestId_idx" ON "FlightReport"("guestId");

-- CreateIndex
CREATE INDEX "Guest_arrivalFlightId_idx" ON "Guest"("arrivalFlightId");

-- CreateIndex
CREATE INDEX "Guest_departureFlightId_idx" ON "Guest"("departureFlightId");

-- AddForeignKey
ALTER TABLE "Guest" ADD CONSTRAINT "Guest_arrivalFlightId_fkey" FOREIGN KEY ("arrivalFlightId") REFERENCES "Flight"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Guest" ADD CONSTRAINT "Guest_departureFlightId_fkey" FOREIGN KEY ("departureFlightId") REFERENCES "Flight"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlightReport" ADD CONSTRAINT "FlightReport_flightId_fkey" FOREIGN KEY ("flightId") REFERENCES "Flight"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlightReport" ADD CONSTRAINT "FlightReport_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

