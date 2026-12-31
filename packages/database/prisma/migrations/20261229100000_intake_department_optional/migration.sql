ALTER TABLE "intake_submissions" ALTER COLUMN "department" DROP NOT NULL;
ALTER TABLE "intake_portals" ADD COLUMN "default_department" TEXT;
