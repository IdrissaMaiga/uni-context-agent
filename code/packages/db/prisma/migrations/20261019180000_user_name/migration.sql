-- The full name of the account holder (architecture.md, Sections 4.2 and 8.5). Additive: one
-- nullable column; existing accounts keep a null name, and the completion gate asks a student for it.

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "name" TEXT;
