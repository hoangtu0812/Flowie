-- Request portals: a share link lets other departments send requests to a team (DTD-1880).
-- Only new tables are added; existing data is unchanged.
-- VI: Cổng nhận yêu cầu: link chia sẻ để phòng ban khác gửi yêu cầu cho một team (DTD-1880).
-- VI: Chỉ thêm bảng mới; dữ liệu hiện có giữ nguyên.
-- CreateTable
CREATE TABLE "intake_portals" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "team_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "intro" TEXT,
    "share_token" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "submission_seq" INTEGER NOT NULL DEFAULT 0,
    "item_seq" INTEGER NOT NULL DEFAULT 0,
    "created_by" TEXT NOT NULL,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "intake_portals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "intake_portal_projects" (
    "portal_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,

    CONSTRAINT "intake_portal_projects_pkey" PRIMARY KEY ("portal_id","project_id")
);

-- CreateTable
CREATE TABLE "intake_participants" (
    "portal_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "email_enabled" BOOLEAN NOT NULL DEFAULT true,
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMP(3),
    "removed_by" TEXT,

    CONSTRAINT "intake_participants_pkey" PRIMARY KEY ("portal_id","user_id")
);

-- CreateTable
CREATE TABLE "intake_submissions" (
    "id" TEXT NOT NULL,
    "portal_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "submitter_id" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'new',
    "waiting_since" TIMESTAMP(3),
    "reopened_at" TIMESTAMP(3),
    "notified_status" TEXT,
    "client_key" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "intake_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "intake_messages" (
    "id" TEXT NOT NULL,
    "submission_id" TEXT NOT NULL,
    "result_id" TEXT,
    "author_id" TEXT,
    "via_mcp" BOOLEAN NOT NULL DEFAULT false,
    "kind" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "data" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "intake_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "intake_items" (
    "id" TEXT NOT NULL,
    "portal_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "issue_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "visibility" TEXT NOT NULL DEFAULT 'draft',
    "close_note" TEXT,
    "published_by" TEXT,
    "published_at" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "intake_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "intake_item_files" (
    "item_id" TEXT NOT NULL,
    "attachment_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "intake_item_files_pkey" PRIMARY KEY ("item_id","attachment_id")
);

-- CreateTable
CREATE TABLE "intake_results" (
    "id" TEXT NOT NULL,
    "submission_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "part" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "item_id" TEXT,
    "explanation" TEXT,
    "proposed" BOOLEAN NOT NULL DEFAULT false,
    "decided_by" TEXT,
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "intake_results_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "intake_portals_share_token_key" ON "intake_portals"("share_token");

-- CreateIndex
CREATE INDEX "intake_portals_workspace_id_archived_at_idx" ON "intake_portals"("workspace_id", "archived_at");

-- CreateIndex
CREATE INDEX "intake_portals_team_id_idx" ON "intake_portals"("team_id");

-- CreateIndex
CREATE INDEX "intake_portal_projects_project_id_idx" ON "intake_portal_projects"("project_id");

-- CreateIndex
CREATE INDEX "intake_participants_user_id_idx" ON "intake_participants"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "intake_submissions_portal_id_number_key" ON "intake_submissions"("portal_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "intake_submissions_submitter_id_client_key_key" ON "intake_submissions"("submitter_id", "client_key");

-- CreateIndex
CREATE INDEX "intake_messages_submission_id_created_at_idx" ON "intake_messages"("submission_id", "created_at");

-- CreateIndex
CREATE INDEX "intake_messages_result_id_idx" ON "intake_messages"("result_id");

-- CreateIndex
CREATE UNIQUE INDEX "intake_items_issue_id_key" ON "intake_items"("issue_id");

-- CreateIndex
CREATE UNIQUE INDEX "intake_items_portal_id_number_key" ON "intake_items"("portal_id", "number");

-- CreateIndex
CREATE INDEX "intake_item_files_attachment_id_idx" ON "intake_item_files"("attachment_id");

-- CreateIndex
CREATE INDEX "intake_results_item_id_idx" ON "intake_results"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "intake_results_submission_id_position_key" ON "intake_results"("submission_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "intake_results_submission_id_item_id_key" ON "intake_results"("submission_id", "item_id");

-- AddForeignKey
ALTER TABLE "intake_portals" ADD CONSTRAINT "intake_portals_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_portals" ADD CONSTRAINT "intake_portals_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_portals" ADD CONSTRAINT "intake_portals_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_portal_projects" ADD CONSTRAINT "intake_portal_projects_portal_id_fkey" FOREIGN KEY ("portal_id") REFERENCES "intake_portals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_portal_projects" ADD CONSTRAINT "intake_portal_projects_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_participants" ADD CONSTRAINT "intake_participants_portal_id_fkey" FOREIGN KEY ("portal_id") REFERENCES "intake_portals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_participants" ADD CONSTRAINT "intake_participants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_participants" ADD CONSTRAINT "intake_participants_removed_by_fkey" FOREIGN KEY ("removed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_submissions" ADD CONSTRAINT "intake_submissions_portal_id_fkey" FOREIGN KEY ("portal_id") REFERENCES "intake_portals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_submissions" ADD CONSTRAINT "intake_submissions_submitter_id_fkey" FOREIGN KEY ("submitter_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_messages" ADD CONSTRAINT "intake_messages_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "intake_submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_messages" ADD CONSTRAINT "intake_messages_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "intake_results"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_messages" ADD CONSTRAINT "intake_messages_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_items" ADD CONSTRAINT "intake_items_portal_id_fkey" FOREIGN KEY ("portal_id") REFERENCES "intake_portals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_items" ADD CONSTRAINT "intake_items_issue_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "issues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_items" ADD CONSTRAINT "intake_items_published_by_fkey" FOREIGN KEY ("published_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_item_files" ADD CONSTRAINT "intake_item_files_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "intake_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_item_files" ADD CONSTRAINT "intake_item_files_attachment_id_fkey" FOREIGN KEY ("attachment_id") REFERENCES "attachments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_results" ADD CONSTRAINT "intake_results_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "intake_submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_results" ADD CONSTRAINT "intake_results_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "intake_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_results" ADD CONSTRAINT "intake_results_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Prisma cannot declare CHECK constraints, so these rules live only here. They hold even when a
-- caller other than the API writes: known states, and no part of a request closed without a reason.
-- VI: Prisma không khai báo được CHECK, nên các quy tắc này chỉ nằm ở đây. Chúng có hiệu lực kể cả
-- VI: khi nơi ghi không phải API: trạng thái hợp lệ, và không phần nào bị đóng mà thiếu lý do.
ALTER TABLE "intake_portals" ADD CONSTRAINT "intake_portals_status_check" CHECK ("status" IN ('open', 'paused', 'closed'));
ALTER TABLE "intake_submissions" ADD CONSTRAINT "intake_submissions_state_check" CHECK ("state" IN ('new', 'reviewing', 'waiting', 'resolved', 'withdrawn'));
ALTER TABLE "intake_messages" ADD CONSTRAINT "intake_messages_kind_check" CHECK ("kind" IN ('reply', 'question', 'explanation', 'event'));
ALTER TABLE "intake_items" ADD CONSTRAINT "intake_items_visibility_check" CHECK ("visibility" IN ('draft', 'published', 'hidden'));
ALTER TABLE "intake_results" ADD CONSTRAINT "intake_results_outcome_check" CHECK (
  ("outcome" IN ('created', 'duplicate') AND "item_id" IS NOT NULL)
  OR ("outcome" IN ('invalid', 'already_done', 'out_of_scope', 'declined', 'no_response')
    AND "explanation" IS NOT NULL AND btrim("explanation") <> '')
);
