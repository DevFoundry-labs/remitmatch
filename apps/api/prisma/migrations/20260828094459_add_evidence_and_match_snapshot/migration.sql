-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_AllocationRevision" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orgId" TEXT NOT NULL,
    "allocationId" TEXT NOT NULL,
    "revisionNumber" INTEGER NOT NULL,
    "digest" TEXT NOT NULL,
    "residualMinor" BIGINT NOT NULL,
    "residualType" TEXT NOT NULL,
    "confidence" TEXT NOT NULL,
    "strategy" TEXT,
    "evidenceJson" TEXT NOT NULL DEFAULT '[]',
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AllocationRevision_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "Allocation" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_AllocationRevision" ("allocationId", "confidence", "createdAt", "createdById", "digest", "id", "orgId", "residualMinor", "residualType", "revisionNumber", "strategy") SELECT "allocationId", "confidence", "createdAt", "createdById", "digest", "id", "orgId", "residualMinor", "residualType", "revisionNumber", "strategy" FROM "AllocationRevision";
DROP TABLE "AllocationRevision";
ALTER TABLE "new_AllocationRevision" RENAME TO "AllocationRevision";
CREATE INDEX "AllocationRevision_orgId_idx" ON "AllocationRevision"("orgId");
CREATE UNIQUE INDEX "AllocationRevision_allocationId_revisionNumber_key" ON "AllocationRevision"("allocationId", "revisionNumber");
CREATE TABLE "new_Payment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orgId" TEXT NOT NULL,
    "payerName" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "valueDate" TEXT,
    "bankReference" TEXT,
    "statedCustomerId" TEXT,
    "externalId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'imported',
    "matchState" TEXT NOT NULL DEFAULT 'pending',
    "lastMatchJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "Payment_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Payment" ("amountMinor", "bankReference", "createdAt", "currency", "externalId", "id", "matchState", "orgId", "payerName", "statedCustomerId", "status", "updatedAt", "valueDate", "version") SELECT "amountMinor", "bankReference", "createdAt", "currency", "externalId", "id", "matchState", "orgId", "payerName", "statedCustomerId", "status", "updatedAt", "valueDate", "version" FROM "Payment";
DROP TABLE "Payment";
ALTER TABLE "new_Payment" RENAME TO "Payment";
CREATE INDEX "Payment_orgId_status_idx" ON "Payment"("orgId", "status");
CREATE UNIQUE INDEX "Payment_orgId_externalId_key" ON "Payment"("orgId", "externalId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
