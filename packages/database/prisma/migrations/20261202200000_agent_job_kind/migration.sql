-- What an AI job does: implement the task, or continue on an open pull request (DTD-1190).
-- VI: Việc job AI làm: implement task, hoặc tiếp tục trên pull request đang mở (DTD-1190).
-- AlterTable
ALTER TABLE "agent_jobs" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'IMPLEMENT';
