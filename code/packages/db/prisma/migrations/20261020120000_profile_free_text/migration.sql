-- The programme and the specialisation as the student types them (architecture.md, Section 8.5;
-- student's decision of Mon 19 October 2026: free text instead of a list). Additive: two nullable
-- columns on StudentProfile. "programme" keeps the resolved known programme that the retrieval
-- filter reads; the existing rows hold only known values, which become their typed text as well.

-- AlterTable
ALTER TABLE "StudentProfile" ADD COLUMN     "programmeText" TEXT,
ADD COLUMN     "specialisationText" TEXT;

-- Backfill: what an existing row holds is what the student chose
UPDATE "StudentProfile" SET "programmeText" = "programme" WHERE "programme" IS NOT NULL;
UPDATE "StudentProfile" SET "specialisationText" = "specialisation" WHERE "specialisation" IS NOT NULL;
