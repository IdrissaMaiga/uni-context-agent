-- The endpoint that served a source guide as OpenRouter names it (architecture.md, Section 4.1):
-- the response gives a display name (Near AI), while the provider column holds the configured slug
-- it maps to (near-ai/fp8), on which the price is looked up. Additive only: one nullable column, no
-- existing row is changed.
-- AlterTable
ALTER TABLE "SourceGuide" ADD COLUMN "servedBy" TEXT;
