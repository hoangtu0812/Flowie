-- Structured spec of each UI Map screen and revision (DTD-1122).
-- VI: Đặc tả có cấu trúc của mỗi màn hình và revision UI Map (DTD-1122).
-- AlterTable
ALTER TABLE "ui_screen_revisions" ADD COLUMN     "spec" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "ui_screens" ADD COLUMN     "spec" JSONB NOT NULL DEFAULT '{}';

