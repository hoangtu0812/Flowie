-- View-only guest team role (DTD-1832). Adding an enum value is backward compatible: existing
-- LEAD, MEMBER, VIEWER and BOT rows keep their role, and only an explicit role change or a new
-- team member produces GUEST.
-- VI: Vai trò khách mời chỉ xem (DTD-1832). Thêm giá trị enum tương thích ngược: các dòng LEAD,
-- VI: MEMBER, VIEWER và BOT hiện có giữ nguyên vai trò, chỉ thao tác đổi vai trò hoặc thêm
-- VI: thành viên mới mới tạo ra GUEST.
ALTER TYPE "TeamMemberRole" ADD VALUE IF NOT EXISTS 'GUEST';
