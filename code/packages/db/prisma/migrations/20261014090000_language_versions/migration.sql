-- The link from a document to its version in the other corpus language (architecture.md,
-- Sections 4.1 and 6.5; open item 10 of Section 13). Additive: one nullable column, its unique
-- index and the self-reference; existing rows keep a null link.

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "languageVersionId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "Document_languageVersionId_key" ON "Document"("languageVersionId");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_languageVersionId_fkey" FOREIGN KEY ("languageVersionId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A document is not its own language version (Prisma keeps check constraints it does not model)
ALTER TABLE "Document" ADD CONSTRAINT "Document_languageVersion_not_self" CHECK ("languageVersionId" <> "id");
