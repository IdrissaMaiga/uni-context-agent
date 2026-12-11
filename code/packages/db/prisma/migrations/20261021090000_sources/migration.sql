-- Sources as the user sees them (architecture.md, Sections 4.1, 5.1 and 6.6). Additive only: no row
-- is changed or removed, and the chunk rows of the frozen snapshot are not touched.
-- * The source kind `text`: text an administrator pasted, parsed as plain text blocks.
-- * Document.isPublic: whether the public API may serve the source; existing rows stay public.
-- * SourceGuide: the summary and key topics of one document version, in a table of its own.
-- * The stages `guide` and `discover`. Their job rows are written by the worker or the command line
--   as running rows, never queued, so a worker without these stages never claims one.
-- * The subject `discovery`, the actions `accepted` and `rejected`, and the tables DiscoveryRun and
--   DiscoveryCandidate of the discovery runs of the admin page.
-- CreateEnum
CREATE TYPE "DiscoveryOrigin" AS ENUM ('sitemap', 'crawl', 'web');

-- CreateEnum
CREATE TYPE "CandidateStatus" AS ENUM ('proposed', 'accepted', 'rejected', 'duplicate');

-- AlterEnum


ALTER TYPE "IngestionStage" ADD VALUE 'guide';
ALTER TYPE "IngestionStage" ADD VALUE 'discover';

-- AlterEnum


ALTER TYPE "RegistryAction" ADD VALUE 'accepted';
ALTER TYPE "RegistryAction" ADD VALUE 'rejected';

-- AlterEnum
ALTER TYPE "RegistrySubject" ADD VALUE 'discovery';

-- AlterEnum
ALTER TYPE "SourceKind" ADD VALUE 'text';

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "isPublic" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "SourceGuide" (
    "id" UUID NOT NULL,
    "documentVersionId" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "summary" TEXT NOT NULL,
    "topics" TEXT[],
    "summaryEn" TEXT,
    "topicsEn" TEXT[],
    "model" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "costUsd" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SourceGuide_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscoveryRun" (
    "id" UUID NOT NULL,
    "topic" TEXT NOT NULL,
    "topicKey" TEXT NOT NULL,
    "webSearch" BOOLEAN NOT NULL DEFAULT false,
    "jobId" UUID,
    "status" "IngestionStatus" NOT NULL DEFAULT 'queued',
    "requestedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "error" TEXT,
    "stats" JSONB,

    CONSTRAINT "DiscoveryRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscoveryCandidate" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "snippet" TEXT,
    "score" DOUBLE PRECISION NOT NULL,
    "origin" "DiscoveryOrigin" NOT NULL,
    "status" "CandidateStatus" NOT NULL DEFAULT 'proposed',
    "sourceId" UUID,
    "decidedBy" UUID,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "DiscoveryCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SourceGuide_documentVersionId_key" ON "SourceGuide"("documentVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "DiscoveryRun_jobId_key" ON "DiscoveryRun"("jobId");

-- CreateIndex
CREATE INDEX "DiscoveryRun_topicKey_createdAt_idx" ON "DiscoveryRun"("topicKey", "createdAt");

-- CreateIndex
CREATE INDEX "DiscoveryRun_createdAt_idx" ON "DiscoveryRun"("createdAt");

-- CreateIndex
CREATE INDEX "DiscoveryCandidate_url_status_idx" ON "DiscoveryCandidate"("url", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DiscoveryCandidate_runId_url_key" ON "DiscoveryCandidate"("runId", "url");

-- AddForeignKey
ALTER TABLE "SourceGuide" ADD CONSTRAINT "SourceGuide_documentVersionId_fkey" FOREIGN KEY ("documentVersionId") REFERENCES "DocumentVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscoveryCandidate" ADD CONSTRAINT "DiscoveryCandidate_runId_fkey" FOREIGN KEY ("runId") REFERENCES "DiscoveryRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

