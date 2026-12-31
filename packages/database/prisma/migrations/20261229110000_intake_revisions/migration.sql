CREATE TABLE "intake_revisions" (
    "id" TEXT NOT NULL,
    "submission_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "author_id" TEXT NOT NULL,
    "by_team" BOOLEAN NOT NULL,
    "department" TEXT,
    "content" TEXT NOT NULL,
    "file_ids" TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "intake_revisions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "intake_revisions_submission_id_number_key" ON "intake_revisions"("submission_id", "number");
ALTER TABLE "intake_revisions" ADD CONSTRAINT "intake_revisions_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "intake_submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "intake_revisions" ADD CONSTRAINT "intake_revisions_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
