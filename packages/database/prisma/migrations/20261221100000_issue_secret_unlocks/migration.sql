-- Per-account 30-minute reveal window for secret blocks in issue descriptions (DTD-1831).
-- Only a new table is added; existing issues and descriptions are unchanged.
-- VI: Khung mở khối bí mật trong mô tả issue 30 phút theo tài khoản (DTD-1831). Chỉ thêm bảng
-- VI: mới; issue và mô tả hiện có giữ nguyên.
CREATE TABLE "issue_secret_unlocks" (
  "user_id" TEXT NOT NULL,
  "unlocked_until" TIMESTAMP(3) NOT NULL,
  "verified_at" TIMESTAMP(3) NOT NULL,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "issue_secret_unlocks_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "issue_secret_unlocks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
