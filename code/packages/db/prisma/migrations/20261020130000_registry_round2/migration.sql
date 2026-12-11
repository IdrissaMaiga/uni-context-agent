-- Round 2 of the audit of the source registry and the worker (architecture.md, Sections 3.3, 4.1,
-- 4.3, 5.6 and 5.7). Additive only: no row is changed or removed.
-- * The action `enabled`, so that enabling a source is recorded as such (it was `edited`).
-- * A unique index on Source.location, so that two administrators cannot register one address at
--   once; the duplicate check of the admin store raced without it. Applied after checking that the
--   live registry holds no duplicate address.
-- * IngestionJob.claimedBy, the worker or command line that runs a job, so that the worker's
--   start-up recovery fails only its own running jobs and stale ones, never a live laptop build.
-- * IndexGeneration, where a BM25 generation number is claimed before its file is written, so the
--   laptop and the server cannot write two files under one number; existing files have no row and
--   are never removed by the cleanup.

-- AlterEnum
ALTER TYPE "RegistryAction" ADD VALUE 'enabled';

-- AlterTable
ALTER TABLE "IngestionJob" ADD COLUMN "claimedBy" TEXT;

-- CreateTable
CREATE TABLE "IndexGeneration" (
    "id" UUID NOT NULL,
    "chunkConfigurationId" UUID NOT NULL,
    "generation" INTEGER NOT NULL,
    "origin" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IndexGeneration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IndexGeneration_chunkConfigurationId_generation_key" ON "IndexGeneration"("chunkConfigurationId", "generation");

-- CreateIndex
CREATE UNIQUE INDEX "Source_location_key" ON "Source"("location");

-- AddForeignKey
ALTER TABLE "IndexGeneration" ADD CONSTRAINT "IndexGeneration_chunkConfigurationId_fkey" FOREIGN KEY ("chunkConfigurationId") REFERENCES "ChunkConfiguration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
