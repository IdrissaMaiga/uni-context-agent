-- The kept credentials of a linked module (architecture.md, Section 8.2, the kept link of 22 Oct 2026):
-- the Neptun code, the password and the granted scopes, sealed under the server key, so that every
-- session of the account links by itself. Additive only: no existing row is changed.
-- CreateTable
CREATE TABLE "ModuleCredential" (
    "userId" UUID NOT NULL,
    "module" "ModuleKind" NOT NULL,
    "ciphertext" TEXT,
    "savedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "lastOutcome" TEXT,
    "lastOutcomeAt" TIMESTAMP(3),

    CONSTRAINT "ModuleCredential_pkey" PRIMARY KEY ("userId","module")
);

-- AddForeignKey
ALTER TABLE "ModuleCredential" ADD CONSTRAINT "ModuleCredential_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
