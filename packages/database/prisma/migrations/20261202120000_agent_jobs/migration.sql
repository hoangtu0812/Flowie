-- AI coding jobs for tasks, held by the assignee's active developer machine (DTD-1163).
-- VI: Job code bằng AI cho task, do máy developer active của người được giao giữ (DTD-1163).
-- CreateTable
CREATE TABLE "agent_jobs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "issue_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "requested_by_id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "machine_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "open_slot" INTEGER DEFAULT 1,
    "busy_slot" INTEGER,
    "lease_expires_at" TIMESTAMP(3),
    "step" TEXT,
    "pr_url" TEXT,
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "agent_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_jobs_status_lease_expires_at_idx" ON "agent_jobs"("status", "lease_expires_at");

-- CreateIndex
CREATE INDEX "agent_jobs_user_id_status_idx" ON "agent_jobs"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "agent_jobs_issue_id_open_slot_key" ON "agent_jobs"("issue_id", "open_slot");

-- CreateIndex
CREATE UNIQUE INDEX "agent_jobs_machine_id_busy_slot_key" ON "agent_jobs"("machine_id", "busy_slot");

-- AddForeignKey
ALTER TABLE "agent_jobs" ADD CONSTRAINT "agent_jobs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_jobs" ADD CONSTRAINT "agent_jobs_issue_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "issues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_jobs" ADD CONSTRAINT "agent_jobs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_jobs" ADD CONSTRAINT "agent_jobs_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_jobs" ADD CONSTRAINT "agent_jobs_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "project_repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_jobs" ADD CONSTRAINT "agent_jobs_machine_id_fkey" FOREIGN KEY ("machine_id") REFERENCES "developer_machines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

