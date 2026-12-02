-- Developer machines paired to a user for AI coding work, and their device-code pairings (DTD-1161).
-- VI: Máy developer ghép với user để nhận việc code bằng AI, và phiên ghép máy kiểu device code (DTD-1161).
-- CreateTable
CREATE TABLE "developer_machines" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "os" TEXT,
    "agent_version" TEXT,
    "claude_version" TEXT,
    "claude_logged_in" BOOLEAN NOT NULL DEFAULT false,
    "repos" JSONB NOT NULL DEFAULT '[]',
    "prefix" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "active_slot" INTEGER,
    "last_seen_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "developer_machines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "developer_machine_pairings" (
    "id" TEXT NOT NULL,
    "device_code_hash" TEXT NOT NULL,
    "user_code" TEXT NOT NULL,
    "machine_name" TEXT NOT NULL,
    "os" TEXT,
    "user_id" TEXT,
    "approved_at" TIMESTAMP(3),
    "consumed_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "developer_machine_pairings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "developer_machines_token_hash_key" ON "developer_machines"("token_hash");

-- CreateIndex
CREATE INDEX "developer_machines_user_id_idx" ON "developer_machines"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "developer_machines_user_id_active_slot_key" ON "developer_machines"("user_id", "active_slot");

-- CreateIndex
CREATE UNIQUE INDEX "developer_machine_pairings_device_code_hash_key" ON "developer_machine_pairings"("device_code_hash");

-- CreateIndex
CREATE UNIQUE INDEX "developer_machine_pairings_user_code_key" ON "developer_machine_pairings"("user_code");

-- CreateIndex
CREATE INDEX "developer_machine_pairings_expires_at_idx" ON "developer_machine_pairings"("expires_at");

-- AddForeignKey
ALTER TABLE "developer_machines" ADD CONSTRAINT "developer_machines_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "developer_machine_pairings" ADD CONSTRAINT "developer_machine_pairings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
