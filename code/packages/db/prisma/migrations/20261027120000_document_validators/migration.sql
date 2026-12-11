-- The validators of the last answer for a document's own address (architecture.md, Section 5.1), so
-- that the linked documents of a listing are fetched with conditional requests as a page or file
-- source is. Additive only: two nullable columns, no existing row is changed.
-- AlterTable
ALTER TABLE "Document" ADD COLUMN "etag" TEXT,
ADD COLUMN "lastModified" TEXT;
