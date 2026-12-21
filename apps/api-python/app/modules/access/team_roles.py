"""Team member roles and what each may do (DTD-918, DTD-1832).

Roles live on `team_members.role`, so one person can be a VIEWER in one team and a MEMBER in
another. Every permission check reads these sets instead of comparing role names, so a new role
needs one entry here (and the enum value in the Prisma schema).
VI: Vai trò thành viên team và quyền của từng vai trò (DTD-918, DTD-1832). Vai trò nằm ở
VI: `team_members.role` nên một người có thể là VIEWER ở team này và MEMBER ở team khác. Mọi
VI: kiểm tra quyền đọc các tập hợp dưới đây thay vì so tên vai trò, nên vai trò mới chỉ cần thêm
VI: một dòng ở đây (và giá trị enum trong Prisma schema).
"""

from typing import Literal

TeamRole = Literal["LEAD", "MEMBER", "VIEWER", "GUEST", "BOT"]
# Roles that may create and change the team's issues, projects and documents. GUEST and VIEWER
# are read-only: they may still comment, react and work with attachments, which are not team
# content writes.
# VI: Các vai trò được tạo và sửa issue, project, document của team. GUEST và VIEWER chỉ đọc:
# VI: họ vẫn comment, react và dùng đính kèm, vốn không phải thao tác ghi nội dung team.
TEAM_WRITE_ROLES = frozenset({"LEAD", "MEMBER", "BOT"})
# Roles that may be assigned the team's issues when picked explicitly. GUEST is allowed here so
# the picker's "More" path can assign a guest on purpose, while VIEWER stays refused.
# VI: Các vai trò được giao issue của team khi được chọn đích danh. GUEST có trong tập này để
# VI: lối "More" của picker gán khách mời có chủ đích, còn VIEWER vẫn bị từ chối.
TEAM_ASSIGNABLE_ROLES = frozenset({"LEAD", "MEMBER", "GUEST", "BOT"})
VIEW_ONLY_MESSAGE = "Your role in this team is view-only."
