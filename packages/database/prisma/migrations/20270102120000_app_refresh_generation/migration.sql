ALTER TABLE "sessions" ADD COLUMN "refresh_generation" INTEGER,
ADD COLUMN "refresh_rotated_at" TIMESTAMP(3);
