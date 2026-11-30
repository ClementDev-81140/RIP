-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Room" (
    "id" TEXT NOT NULL,
    "seed" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "phase" TEXT NOT NULL,
    "creator" TEXT NOT NULL,
    "nextPlayerNumber" INTEGER NOT NULL,
    "phaseEndsAt" TIMESTAMP(3),
    "turn" INTEGER NOT NULL DEFAULT 0,
    "lastTurn" JSONB,
    "extra" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Player" (
    "roomId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "tokenDigest" TEXT,
    "hq" INTEGER,
    "ready" BOOLEAN NOT NULL DEFAULT false,
    "left" BOOLEAN NOT NULL DEFAULT false,
    "bot" JSONB,
    "lastSeenAt" TIMESTAMP(3),

    CONSTRAINT "Player_pkey" PRIMARY KEY ("roomId","id")
);

-- CreateTable
CREATE TABLE "PendingOrder" (
    "roomId" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "order" JSONB NOT NULL,

    CONSTRAINT "PendingOrder_pkey" PRIMARY KEY ("roomId","seq")
);

-- CreateTable
CREATE TABLE "Turn" (
    "roomId" TEXT NOT NULL,
    "turn" INTEGER NOT NULL,
    "state" JSONB NOT NULL,
    "orders" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Turn_pkey" PRIMARY KEY ("roomId","turn")
);

-- CreateTable
CREATE TABLE "Event" (
    "roomId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "turn" INTEGER NOT NULL,
    "event" JSONB NOT NULL,

    CONSTRAINT "Event_pkey" PRIMARY KEY ("roomId","seq")
);

-- CreateIndex
CREATE INDEX "Room_phase_idx" ON "Room"("phase");

-- CreateIndex
CREATE INDEX "Room_endedAt_idx" ON "Room"("endedAt");

-- AddForeignKey
ALTER TABLE "Player" ADD CONSTRAINT "Player_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingOrder" ADD CONSTRAINT "PendingOrder_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Turn" ADD CONSTRAINT "Turn_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

