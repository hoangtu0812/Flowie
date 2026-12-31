-- Descriptions written before are plain text and stay so until somebody edits them (DTD-2298).
-- VI: Mô tả viết từ trước là chữ thường và giữ nguyên cho tới khi có người sửa (DTD-2298).
ALTER TABLE "intake_portals" ADD COLUMN "intro_format" TEXT NOT NULL DEFAULT 'text';
ALTER TABLE "intake_portals" ADD CONSTRAINT "intake_portals_intro_format_check" CHECK ("intro_format" IN ('text', 'markdown'));
