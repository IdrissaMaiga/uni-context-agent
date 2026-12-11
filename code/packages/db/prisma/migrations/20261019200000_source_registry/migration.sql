-- The source registry of the admin page (architecture.md, Sections 3.1, 3.2, 4.1, 4.3 and 5.1).
-- Additive: the version of a source and of a document for the optimistic concurrency of their
-- edits (If-Match), the count of a source's failed checks in a row, and the subject of a
-- whole-corpus job request in the change history. Existing rows start at version 1 and no failure.

-- AlterEnum
ALTER TYPE "RegistrySubject" ADD VALUE 'corpus';

-- AlterTable
ALTER TABLE "Source" ADD COLUMN     "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;
