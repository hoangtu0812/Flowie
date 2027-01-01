CREATE TABLE "app_sign_in_codes" (
  "id" TEXT NOT NULL,
  "token_hash" TEXT NOT NULL,
  "challenge" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "session_id" TEXT NOT NULL,
  "auth_version" INTEGER NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "consumed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "app_sign_in_codes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "app_sign_in_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "app_sign_in_codes_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "app_sign_in_codes_token_hash_key" ON "app_sign_in_codes"("token_hash");
CREATE INDEX "app_sign_in_codes_user_id_idx" ON "app_sign_in_codes"("user_id");
CREATE INDEX "app_sign_in_codes_session_id_idx" ON "app_sign_in_codes"("session_id");
CREATE INDEX "app_sign_in_codes_expires_at_idx" ON "app_sign_in_codes"("expires_at");
