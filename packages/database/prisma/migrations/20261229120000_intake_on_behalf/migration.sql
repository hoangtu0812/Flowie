ALTER TABLE "intake_submissions" ADD COLUMN "on_behalf_id" TEXT;
ALTER TABLE "intake_submissions" ADD CONSTRAINT "intake_submissions_on_behalf_id_fkey" FOREIGN KEY ("on_behalf_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "intake_submissions_on_behalf_id_idx" ON "intake_submissions"("on_behalf_id");
