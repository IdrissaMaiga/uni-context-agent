-- CreateEnum
CREATE TYPE "SourceKind" AS ENUM ('page', 'file', 'listing', 'upload');

-- CreateEnum
CREATE TYPE "ReviewPolicy" AS ENUM ('review', 'auto');

-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('regulation', 'curriculum', 'subject_sheet', 'timetable', 'calendar', 'procedure');

-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('pending_review', 'active', 'excluded', 'missing');

-- CreateEnum
CREATE TYPE "Language" AS ENUM ('hu', 'en');

-- CreateEnum
CREATE TYPE "ParseStatus" AS ENUM ('pending', 'parsed', 'failed');

-- CreateEnum
CREATE TYPE "ChunkStrategy" AS ENUM ('structure', 'fixed', 'semantic');

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('student', 'administrator');

-- CreateEnum
CREATE TYPE "ProfileOrigin" AS ENUM ('manual', 'neptun');

-- CreateEnum
CREATE TYPE "ModuleKind" AS ENUM ('neptun', 'email', 'calendar', 'lms', 'custom');

-- CreateEnum
CREATE TYPE "ModuleStatus" AS ENUM ('active', 'expired', 'unlinked');

-- CreateEnum
CREATE TYPE "MessageRole" AS ENUM ('user', 'assistant', 'tool');

-- CreateEnum
CREATE TYPE "Branch" AS ENUM ('document', 'personal');

-- CreateEnum
CREATE TYPE "IngestionStage" AS ENUM ('fetch', 'parse', 'chunk', 'embed', 'index', 'switch');

-- CreateEnum
CREATE TYPE "IngestionStatus" AS ENUM ('queued', 'running', 'succeeded', 'failed', 'skipped_unchanged');

-- CreateEnum
CREATE TYPE "IngestionTrigger" AS ENUM ('schedule', 'administrator', 'discovery');

-- CreateEnum
CREATE TYPE "RegistrySubject" AS ENUM ('source', 'document', 'tag');

-- CreateEnum
CREATE TYPE "RegistryAction" AS ENUM ('created', 'edited', 'disabled', 'fetched', 'unchanged', 'changed', 'discovered', 'approved', 'excluded', 'missing', 'failed', 'uploaded', 'reindexed', 'tagged', 'untagged', 'deleted');

-- CreateEnum
CREATE TYPE "RetrievalMethod" AS ENUM ('bm25', 'dense', 'hybrid');

-- CreateTable
CREATE TABLE "Source" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "SourceKind" NOT NULL,
    "location" TEXT NOT NULL,
    "includePrefix" TEXT,
    "includeTypes" TEXT[],
    "checkInterval" INTEGER,
    "reviewPolicy" "ReviewPolicy" NOT NULL DEFAULT 'review',
    "defaultDocumentType" "DocumentType",
    "defaultProgrammes" TEXT[],
    "defaultLanguage" "Language",
    "defaultValidity" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "lastCheckedAt" TIMESTAMP(3),
    "lastChangeAt" TIMESTAMP(3),
    "lastStatus" TEXT,
    "etag" TEXT,
    "lastModified" TEXT,

    CONSTRAINT "Source_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "canonicalUrl" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "documentType" "DocumentType" NOT NULL,
    "programmes" TEXT[],
    "language" "Language" NOT NULL,
    "validFrom" DATE,
    "validTo" DATE,
    "status" "DocumentStatus" NOT NULL DEFAULT 'pending_review',
    "lockedFields" TEXT[],
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "currentVersionId" UUID,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentVersion" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "contentHash" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "pageCount" INTEGER,
    "ocrPages" INTEGER[],
    "parseWarnings" TEXT[],
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uploadedById" UUID,
    "parseStatus" "ParseStatus" NOT NULL DEFAULT 'pending',
    "supersededAt" TIMESTAMP(3),

    CONSTRAINT "DocumentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OcrTranscription" (
    "id" UUID NOT NULL,
    "documentVersionId" UUID NOT NULL,
    "page" INTEGER NOT NULL,
    "model" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OcrTranscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tag" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "labelHu" TEXT NOT NULL,
    "labelEn" TEXT NOT NULL,
    "group" TEXT,
    "description" TEXT,
    "colour" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceTag" (
    "sourceId" UUID NOT NULL,
    "tagId" UUID NOT NULL,

    CONSTRAINT "SourceTag_pkey" PRIMARY KEY ("sourceId","tagId")
);

-- CreateTable
CREATE TABLE "DocumentTag" (
    "documentId" UUID NOT NULL,
    "tagId" UUID NOT NULL,

    CONSTRAINT "DocumentTag_pkey" PRIMARY KEY ("documentId","tagId")
);

-- CreateTable
CREATE TABLE "Chunk" (
    "id" UUID NOT NULL,
    "documentVersionId" UUID NOT NULL,
    "chunkConfigurationId" UUID NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "tokenCount" INTEGER NOT NULL,
    "contentHash" TEXT NOT NULL,
    "headingPath" TEXT[],
    "sectionNumber" TEXT,
    "page" INTEGER,
    "bodyStart" INTEGER NOT NULL,
    "bodyEnd" INTEGER NOT NULL,
    "language" "Language" NOT NULL,
    "programmes" TEXT[],
    "documentType" "DocumentType" NOT NULL,
    "validFrom" DATE,
    "validTo" DATE,
    "tags" TEXT[],

    CONSTRAINT "Chunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChunkConfiguration" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "strategy" "ChunkStrategy" NOT NULL,
    "size" INTEGER NOT NULL,
    "overlap" INTEGER NOT NULL,
    "tokeniser" TEXT NOT NULL,

    CONSTRAINT "ChunkConfiguration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmbeddingConfiguration" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "dimensions" INTEGER NOT NULL,
    "passagePrefix" TEXT NOT NULL DEFAULT '',
    "queryPrefix" TEXT NOT NULL DEFAULT '',
    "maxInputTokens" INTEGER NOT NULL,
    "threshold" DOUBLE PRECISION,

    CONSTRAINT "EmbeddingConfiguration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RerankerConfiguration" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "depth" INTEGER NOT NULL DEFAULT 10,
    "maxDocumentTokens" INTEGER NOT NULL DEFAULT 256,
    "threshold" DOUBLE PRECISION,

    CONSTRAINT "RerankerConfiguration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'student',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentProfile" (
    "userId" UUID NOT NULL,
    "programme" TEXT,
    "specialisation" TEXT,
    "semester" INTEGER,
    "answerLanguage" "Language" NOT NULL DEFAULT 'hu',
    "personalisation" BOOLEAN NOT NULL DEFAULT true,
    "programmeOrigin" "ProfileOrigin" NOT NULL DEFAULT 'manual',
    "programmeConfirmedAt" TIMESTAMP(3),
    "specialisationOrigin" "ProfileOrigin" NOT NULL DEFAULT 'manual',
    "specialisationConfirmedAt" TIMESTAMP(3),
    "semesterOrigin" "ProfileOrigin" NOT NULL DEFAULT 'manual',
    "semesterConfirmedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "ModuleLink" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "module" "ModuleKind" NOT NULL,
    "status" "ModuleStatus" NOT NULL,
    "scopes" TEXT[],
    "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastRefreshedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "ModuleLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Conversation" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "title" TEXT,
    "synopsis" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Message" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "role" "MessageRole" NOT NULL,
    "text" TEXT NOT NULL,
    "language" "Language",
    "branch" "Branch",
    "toolNames" TEXT[],
    "trace" JSONB,
    "citedChunkIds" UUID[],
    "citedSources" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Feedback" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IngestionJob" (
    "id" UUID NOT NULL,
    "sourceId" UUID,
    "documentId" UUID,
    "stage" "IngestionStage" NOT NULL,
    "status" "IngestionStatus" NOT NULL DEFAULT 'queued',
    "trigger" "IngestionTrigger" NOT NULL,
    "requestedById" UUID,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "error" TEXT,
    "documentsCount" INTEGER NOT NULL DEFAULT 0,
    "chunksCount" INTEGER NOT NULL DEFAULT 0,
    "chunkConfigurationId" UUID,
    "embeddingConfigurationId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IngestionJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistryEvent" (
    "id" UUID NOT NULL,
    "subject" "RegistrySubject" NOT NULL,
    "subjectId" UUID NOT NULL,
    "sourceId" UUID,
    "actor" TEXT NOT NULL,
    "action" "RegistryAction" NOT NULL,
    "detail" JSONB,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RegistryEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActiveConfiguration" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "chunkConfigurationId" UUID NOT NULL,
    "embeddingConfigurationId" UUID NOT NULL,
    "retrievalMethod" "RetrievalMethod" NOT NULL,
    "rerankingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "rerankerConfigurationId" UUID,
    "contextTokenBudget" INTEGER NOT NULL,
    "candidates" INTEGER NOT NULL,
    "rrfK" INTEGER NOT NULL,
    "bm25Generation" INTEGER NOT NULL,
    "activatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActiveConfiguration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvaluationRun" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "chunkConfigurationId" UUID NOT NULL,
    "embeddingConfigurationId" UUID NOT NULL,
    "retrievalMethod" "RetrievalMethod" NOT NULL,
    "reranking" BOOLEAN NOT NULL,
    "rerankerConfigurationId" UUID,
    "rrfK" INTEGER NOT NULL,
    "questionSetChecksum" TEXT NOT NULL,
    "corpusSnapshotDate" DATE NOT NULL,
    "codeTag" TEXT NOT NULL,
    "seed" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "summary" JSONB,

    CONSTRAINT "EvaluationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvaluationResult" (
    "runId" UUID NOT NULL,
    "questionId" TEXT NOT NULL,
    "rankedChunkIds" UUID[],
    "metrics" JSONB NOT NULL,
    "latencyMs" INTEGER NOT NULL,

    CONSTRAINT "EvaluationResult_pkey" PRIMARY KEY ("runId","questionId")
);

-- CreateIndex
CREATE INDEX "Source_enabled_lastCheckedAt_idx" ON "Source"("enabled", "lastCheckedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Document_currentVersionId_key" ON "Document"("currentVersionId");

-- CreateIndex
CREATE INDEX "Document_status_documentType_idx" ON "Document"("status", "documentType");

-- CreateIndex
CREATE UNIQUE INDEX "Document_sourceId_canonicalUrl_key" ON "Document"("sourceId", "canonicalUrl");

-- CreateIndex
CREATE INDEX "DocumentVersion_contentHash_idx" ON "DocumentVersion"("contentHash");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersion_documentId_version_key" ON "DocumentVersion"("documentId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "OcrTranscription_documentVersionId_page_key" ON "OcrTranscription"("documentVersionId", "page");

-- CreateIndex
CREATE UNIQUE INDEX "Tag_slug_key" ON "Tag"("slug");

-- CreateIndex
CREATE INDEX "SourceTag_tagId_idx" ON "SourceTag"("tagId");

-- CreateIndex
CREATE INDEX "DocumentTag_tagId_idx" ON "DocumentTag"("tagId");

-- CreateIndex
CREATE INDEX "Chunk_chunkConfigurationId_contentHash_idx" ON "Chunk"("chunkConfigurationId", "contentHash");

-- CreateIndex
CREATE UNIQUE INDEX "Chunk_documentVersionId_chunkConfigurationId_chunkIndex_key" ON "Chunk"("documentVersionId", "chunkConfigurationId", "chunkIndex");

-- CreateIndex
CREATE UNIQUE INDEX "ChunkConfiguration_name_key" ON "ChunkConfiguration"("name");

-- CreateIndex
CREATE UNIQUE INDEX "EmbeddingConfiguration_name_key" ON "EmbeddingConfiguration"("name");

-- CreateIndex
CREATE UNIQUE INDEX "RerankerConfiguration_name_key" ON "RerankerConfiguration"("name");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "ModuleLink_userId_module_key" ON "ModuleLink"("userId", "module");

-- CreateIndex
CREATE INDEX "Conversation_userId_updatedAt_idx" ON "Conversation"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "Message_conversationId_createdAt_idx" ON "Message"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "Feedback_messageId_idx" ON "Feedback"("messageId");

-- CreateIndex
CREATE INDEX "IngestionJob_status_stage_createdAt_idx" ON "IngestionJob"("status", "stage", "createdAt");

-- CreateIndex
CREATE INDEX "IngestionJob_sourceId_idx" ON "IngestionJob"("sourceId");

-- CreateIndex
CREATE INDEX "IngestionJob_documentId_idx" ON "IngestionJob"("documentId");

-- CreateIndex
CREATE INDEX "RegistryEvent_subject_subjectId_at_idx" ON "RegistryEvent"("subject", "subjectId", "at");

-- CreateIndex
CREATE INDEX "RegistryEvent_sourceId_at_idx" ON "RegistryEvent"("sourceId", "at");

-- AddForeignKey
ALTER TABLE "Source" ADD CONSTRAINT "Source_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Source" ADD CONSTRAINT "Source_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_currentVersionId_fkey" FOREIGN KEY ("currentVersionId") REFERENCES "DocumentVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OcrTranscription" ADD CONSTRAINT "OcrTranscription_documentVersionId_fkey" FOREIGN KEY ("documentVersionId") REFERENCES "DocumentVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tag" ADD CONSTRAINT "Tag_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceTag" ADD CONSTRAINT "SourceTag_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceTag" ADD CONSTRAINT "SourceTag_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "Tag"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentTag" ADD CONSTRAINT "DocumentTag_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentTag" ADD CONSTRAINT "DocumentTag_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "Tag"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chunk" ADD CONSTRAINT "Chunk_documentVersionId_fkey" FOREIGN KEY ("documentVersionId") REFERENCES "DocumentVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chunk" ADD CONSTRAINT "Chunk_chunkConfigurationId_fkey" FOREIGN KEY ("chunkConfigurationId") REFERENCES "ChunkConfiguration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentProfile" ADD CONSTRAINT "StudentProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModuleLink" ADD CONSTRAINT "ModuleLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IngestionJob" ADD CONSTRAINT "IngestionJob_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IngestionJob" ADD CONSTRAINT "IngestionJob_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IngestionJob" ADD CONSTRAINT "IngestionJob_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IngestionJob" ADD CONSTRAINT "IngestionJob_chunkConfigurationId_fkey" FOREIGN KEY ("chunkConfigurationId") REFERENCES "ChunkConfiguration"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IngestionJob" ADD CONSTRAINT "IngestionJob_embeddingConfigurationId_fkey" FOREIGN KEY ("embeddingConfigurationId") REFERENCES "EmbeddingConfiguration"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistryEvent" ADD CONSTRAINT "RegistryEvent_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActiveConfiguration" ADD CONSTRAINT "ActiveConfiguration_chunkConfigurationId_fkey" FOREIGN KEY ("chunkConfigurationId") REFERENCES "ChunkConfiguration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActiveConfiguration" ADD CONSTRAINT "ActiveConfiguration_embeddingConfigurationId_fkey" FOREIGN KEY ("embeddingConfigurationId") REFERENCES "EmbeddingConfiguration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActiveConfiguration" ADD CONSTRAINT "ActiveConfiguration_rerankerConfigurationId_fkey" FOREIGN KEY ("rerankerConfigurationId") REFERENCES "RerankerConfiguration"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvaluationRun" ADD CONSTRAINT "EvaluationRun_chunkConfigurationId_fkey" FOREIGN KEY ("chunkConfigurationId") REFERENCES "ChunkConfiguration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvaluationRun" ADD CONSTRAINT "EvaluationRun_embeddingConfigurationId_fkey" FOREIGN KEY ("embeddingConfigurationId") REFERENCES "EmbeddingConfiguration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvaluationRun" ADD CONSTRAINT "EvaluationRun_rerankerConfigurationId_fkey" FOREIGN KEY ("rerankerConfigurationId") REFERENCES "RerankerConfiguration"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvaluationResult" ADD CONSTRAINT "EvaluationResult_runId_fkey" FOREIGN KEY ("runId") REFERENCES "EvaluationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ActiveConfiguration is a single row (docs/architecture.md, Section 4.3); Prisma has no check
-- constraints, so the migration adds it by hand
ALTER TABLE "ActiveConfiguration" ADD CONSTRAINT "ActiveConfiguration_single_row" CHECK ("id" = 1);
