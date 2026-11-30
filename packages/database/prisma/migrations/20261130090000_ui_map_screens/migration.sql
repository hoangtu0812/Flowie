-- UI Map: one canvas of screens per project repository, with screen revisions (DTD-1105).
-- VI: UI Map: mỗi repository của dự án một canvas màn hình, kèm revision của màn hình (DTD-1105).
-- CreateTable
CREATE TABLE "ui_screens" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "html" TEXT NOT NULL DEFAULT '',
    "links" JSONB NOT NULL DEFAULT '[]',
    "x" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "y" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_by" TEXT NOT NULL,
    "updated_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ui_screens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ui_screen_revisions" (
    "id" TEXT NOT NULL,
    "screen_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "version" INTEGER,
    "base_version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "html" TEXT NOT NULL,
    "links" JSONB NOT NULL DEFAULT '[]',
    "issue_id" TEXT,
    "change_summary" TEXT NOT NULL DEFAULT '',
    "actor_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "applied_at" TIMESTAMP(3),

    CONSTRAINT "ui_screen_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ui_screens_repository_id_key_key" ON "ui_screens"("repository_id", "key");

-- CreateIndex
CREATE INDEX "ui_screen_revisions_issue_id_idx" ON "ui_screen_revisions"("issue_id");

-- CreateIndex
CREATE UNIQUE INDEX "ui_screen_revisions_screen_id_version_key" ON "ui_screen_revisions"("screen_id", "version");

-- AddForeignKey
ALTER TABLE "ui_screens" ADD CONSTRAINT "ui_screens_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "project_repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ui_screen_revisions" ADD CONSTRAINT "ui_screen_revisions_screen_id_fkey" FOREIGN KEY ("screen_id") REFERENCES "ui_screens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ui_screen_revisions" ADD CONSTRAINT "ui_screen_revisions_issue_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "issues"("id") ON DELETE SET NULL ON UPDATE CASCADE;

