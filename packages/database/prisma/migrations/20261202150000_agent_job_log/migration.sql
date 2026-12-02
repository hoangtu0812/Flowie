-- Output tail of a failed AI job, shown on the task (DTD-1164).
-- VI: Phần cuối output của job AI bị lỗi, hiện trên task (DTD-1164).
-- AlterTable
ALTER TABLE "agent_jobs" ADD COLUMN     "log" TEXT;
