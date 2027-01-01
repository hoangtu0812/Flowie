ALTER TABLE "sessions" ADD COLUMN "refresh_attempt_hash" TEXT,
ADD COLUMN "refresh_generation" INTEGER;
