-- Review comments pinned on UI Map screens (DTD-1127).
-- VI: Góp ý duyệt ghim trên màn hình UI Map (DTD-1127).
-- CreateTable
CREATE TABLE "ui_screen_comments" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "screen_id" TEXT NOT NULL,
    "revision_id" TEXT,
    "parent_id" TEXT,
    "x" DOUBLE PRECISION,
    "y" DOUBLE PRECISION,
    "body" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),
    "resolved_by" TEXT,

    CONSTRAINT "ui_screen_comments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ui_screen_comments_screen_id_created_at_idx" ON "ui_screen_comments"("screen_id", "created_at");

-- AddForeignKey
ALTER TABLE "ui_screen_comments" ADD CONSTRAINT "ui_screen_comments_screen_id_fkey" FOREIGN KEY ("screen_id") REFERENCES "ui_screens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ui_screen_comments" ADD CONSTRAINT "ui_screen_comments_revision_id_fkey" FOREIGN KEY ("revision_id") REFERENCES "ui_screen_revisions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ui_screen_comments" ADD CONSTRAINT "ui_screen_comments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "ui_screen_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

