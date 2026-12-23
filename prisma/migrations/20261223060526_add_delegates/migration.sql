-- CreateEnum
CREATE TYPE "DelegateRequestStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED');

-- CreateTable
CREATE TABLE "delegates" (
    "id" TEXT NOT NULL,
    "username" TEXT,
    "passwordHash" TEXT,
    "name" TEXT,
    "phone" TEXT,
    "accessExpiresAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT NOT NULL,
    "halaqaId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delegates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delegatePermissions" (
    "id" TEXT NOT NULL,
    "delegateId" TEXT NOT NULL,
    "permissionId" TEXT NOT NULL,
    "scope" "ScopeType" NOT NULL,

    CONSTRAINT "delegatePermissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delegateRequests" (
    "id" TEXT NOT NULL,
    "delegateId" TEXT NOT NULL,
    "arabicActionName" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "body" JSONB NOT NULL,
    "status" "DelegateRequestStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "delegateRequests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "delegates_username_key" ON "delegates"("username");

-- CreateIndex
CREATE UNIQUE INDEX "delegatePermissions_delegateId_permissionId_scope_key" ON "delegatePermissions"("delegateId", "permissionId", "scope");

-- AddForeignKey
ALTER TABLE "delegates" ADD CONSTRAINT "delegates_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "StaffMembers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delegates" ADD CONSTRAINT "delegates_halaqaId_fkey" FOREIGN KEY ("halaqaId") REFERENCES "Halaqas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delegatePermissions" ADD CONSTRAINT "delegatePermissions_delegateId_fkey" FOREIGN KEY ("delegateId") REFERENCES "delegates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delegatePermissions" ADD CONSTRAINT "delegatePermissions_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "Permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delegateRequests" ADD CONSTRAINT "delegateRequests_delegateId_fkey" FOREIGN KEY ("delegateId") REFERENCES "delegates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

