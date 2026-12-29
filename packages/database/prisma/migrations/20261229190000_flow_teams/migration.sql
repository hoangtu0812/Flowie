-- A project's flows on the web, the tasks given to them and the answers to their questions (DTD-2327). Only adds.
-- VI: Quy trình của dự án trên web, các task giao cho chúng và câu trả lời cho câu hỏi của chúng (DTD-2327). Chỉ thêm.
-- AlterTable
ALTER TABLE "developer_machines" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'AGENT';

-- AlterTable
ALTER TABLE "developer_machine_pairings" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'AGENT';

-- CreateTable
CREATE TABLE "flow_teams" (
    "project_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "machine_id" TEXT,
    "flows" JSONB NOT NULL DEFAULT '[]',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "flow_teams_pkey" PRIMARY KEY ("project_id")
);

-- CreateTable
CREATE TABLE "flow_team_members" (
    "project_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "added_by_id" TEXT,
    "agreed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "flow_team_members_pkey" PRIMARY KEY ("project_id","user_id")
);

-- CreateTable
CREATE TABLE "flow_team_runs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "issue_id" TEXT NOT NULL,
    "given_by_id" TEXT NOT NULL,
    "machine_id" TEXT,
    "flow_name" TEXT NOT NULL,
    "flow_hash" TEXT NOT NULL,
    "steps" JSONB NOT NULL,
    "task_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "rev" INTEGER NOT NULL DEFAULT 0,
    "state" JSONB NOT NULL DEFAULT '{}',
    "pr_url" TEXT,
    "code" TEXT,
    "open_slot" INTEGER DEFAULT 1,
    "stop_requested_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "flow_team_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "flow_team_answers" (
    "id" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "ask_id" TEXT NOT NULL,
    "option" TEXT NOT NULL,
    "commit" TEXT,
    "answered_by_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "open_slot" INTEGER DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "flow_team_answers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "flow_teams_machine_id_idx" ON "flow_teams"("machine_id");

-- CreateIndex
CREATE INDEX "flow_teams_workspace_id_idx" ON "flow_teams"("workspace_id");

-- CreateIndex
CREATE INDEX "flow_team_members_user_id_idx" ON "flow_team_members"("user_id");

-- CreateIndex
CREATE INDEX "flow_team_runs_project_id_created_at_idx" ON "flow_team_runs"("project_id", "created_at");

-- CreateIndex
CREATE INDEX "flow_team_runs_machine_id_open_slot_idx" ON "flow_team_runs"("machine_id", "open_slot");

-- CreateIndex
CREATE UNIQUE INDEX "flow_team_runs_issue_id_open_slot_key" ON "flow_team_runs"("issue_id", "open_slot");

-- CreateIndex
CREATE UNIQUE INDEX "flow_team_answers_run_id_ask_id_open_slot_key" ON "flow_team_answers"("run_id", "ask_id", "open_slot");

-- AddForeignKey
ALTER TABLE "flow_teams" ADD CONSTRAINT "flow_teams_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flow_teams" ADD CONSTRAINT "flow_teams_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flow_teams" ADD CONSTRAINT "flow_teams_machine_id_fkey" FOREIGN KEY ("machine_id") REFERENCES "developer_machines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flow_team_members" ADD CONSTRAINT "flow_team_members_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "flow_teams"("project_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flow_team_members" ADD CONSTRAINT "flow_team_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flow_team_members" ADD CONSTRAINT "flow_team_members_added_by_id_fkey" FOREIGN KEY ("added_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flow_team_runs" ADD CONSTRAINT "flow_team_runs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flow_team_runs" ADD CONSTRAINT "flow_team_runs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flow_team_runs" ADD CONSTRAINT "flow_team_runs_issue_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "issues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flow_team_runs" ADD CONSTRAINT "flow_team_runs_given_by_id_fkey" FOREIGN KEY ("given_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flow_team_runs" ADD CONSTRAINT "flow_team_runs_machine_id_fkey" FOREIGN KEY ("machine_id") REFERENCES "developer_machines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flow_team_answers" ADD CONSTRAINT "flow_team_answers_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "flow_team_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flow_team_answers" ADD CONSTRAINT "flow_team_answers_answered_by_id_fkey" FOREIGN KEY ("answered_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
