-- UI Map design kit per project repository (DTD-1113).
-- VI: Design kit UI Map cho mỗi repository của dự án (DTD-1113).
-- CreateTable
CREATE TABLE "ui_kits" (
    "repository_id" TEXT NOT NULL,
    "head" TEXT NOT NULL DEFAULT '',
    "components" TEXT NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 0,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ui_kits_pkey" PRIMARY KEY ("repository_id")
);

-- AddForeignKey
ALTER TABLE "ui_kits" ADD CONSTRAINT "ui_kits_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "project_repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

