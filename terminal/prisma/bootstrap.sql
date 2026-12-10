-- CreateTable
CREATE TABLE "AirzkSetting" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slot" TEXT NOT NULL DEFAULT 'primary',
    "value" JSONB NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "BootSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "themeId" TEXT NOT NULL,
    "speed" TEXT NOT NULL,
    "fieldOps" INTEGER NOT NULL,
    "proveMs" REAL NOT NULL,
    "verifyMs" REAL NOT NULL,
    "proofSize" INTEGER NOT NULL,
    "merkleRoot" TEXT NOT NULL,
    "selfTest" JSONB NOT NULL,
    "lines" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Receipt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "label" TEXT NOT NULL,
    "backend" TEXT NOT NULL,
    "programHash" TEXT NOT NULL,
    "programSrc" TEXT NOT NULL,
    "steps" INTEGER NOT NULL,
    "traceRows" INTEGER NOT NULL,
    "proveMs" REAL NOT NULL,
    "verifyMs" REAL NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "proofBytes" TEXT NOT NULL,
    "publicInputs" TEXT NOT NULL,
    "merkleRoot" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "constraints" INTEGER NOT NULL,
    "queries" INTEGER NOT NULL,
    "l1Ready" BOOLEAN NOT NULL DEFAULT false,
    "payloadKind" TEXT NOT NULL DEFAULT 'zkasm',
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Settlement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "receiptId" TEXT NOT NULL,
    "receiptLabel" TEXT NOT NULL,
    "userOpHash" TEXT NOT NULL,
    "txHash" TEXT NOT NULL,
    "sender" TEXT NOT NULL,
    "paymaster" TEXT NOT NULL,
    "entryPoint" TEXT NOT NULL,
    "bundler" TEXT NOT NULL,
    "callGasLimit" INTEGER NOT NULL,
    "gasSponsored" INTEGER NOT NULL,
    "userCostWei" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'SIMULATED',
    "pipeline" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Claim" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "settlementId" TEXT,
    "receiptId" TEXT,
    "subject" TEXT NOT NULL,
    "claimType" TEXT NOT NULL,
    "statement" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "anchoredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "GaslessState" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'primary',
    "paymaster" TEXT NOT NULL,
    "entryPoint" TEXT NOT NULL,
    "bundler" TEXT NOT NULL,
    "treasuryWei" TEXT NOT NULL,
    "sponsoredWei" TEXT NOT NULL DEFAULT '0',
    "gasSponsoredEvm" INTEGER NOT NULL DEFAULT 0,
    "opsCount" INTEGER NOT NULL DEFAULT 0
);

-- CreateTable
CREATE TABLE "McpCall" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tool" TEXT NOT NULL,
    "args" JSONB NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "UserProgram" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "src" TEXT NOT NULL,
    "runs" INTEGER NOT NULL DEFAULT 0,
    "proves" INTEGER NOT NULL DEFAULT 0,
    "lastResult" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "AirzkSetting_slot_key" ON "AirzkSetting"("slot");

-- CreateIndex
CREATE INDEX "Receipt_createdAt_idx" ON "Receipt"("createdAt");

-- CreateIndex
CREATE INDEX "Settlement_createdAt_idx" ON "Settlement"("createdAt");

-- CreateIndex
CREATE INDEX "Claim_anchoredAt_idx" ON "Claim"("anchoredAt");

-- CreateIndex
CREATE UNIQUE INDEX "UserProgram_name_key" ON "UserProgram"("name");
