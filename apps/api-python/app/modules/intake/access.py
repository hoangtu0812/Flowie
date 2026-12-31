"""Who may use a portal. Joining one grants nothing outside this package.

VI: Ai được dùng một cổng. Tham gia cổng không cho quyền nào ngoài package này.
"""

from __future__ import annotations

from typing import Any
from urllib.parse import urlsplit

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.errors import ApiError
from ..access.team_roles import TEAM_WRITE_ROLES
from .queries import (
    FILE_ACCESS_SELECT_INTAKE_SUBMISSIONS,
    INTRO_FILE_ACCESS_SELECT_INTAKE_PORTALS,
    MANAGED_PORTAL_SELECT_INTAKE_PORTALS,
    OPEN_PORTAL_SELECT_INTAKE_PORTALS,
)


def not_found() -> ApiError:
    # One answer for a wrong link, a closed portal, a portal never joined and someone else's post, so
    # nobody can tell which of them exists.
    # VI: Một câu trả lời cho link sai, cổng đã đóng, cổng chưa tham gia và bài của người khác, để
    # VI: không ai dò được cái nào có thật.
    return ApiError(404, "This request portal is not available.", "Not Found")


async def same_origin(request: Request) -> None:
    """Refuses a write sent from another site's page. VI: Từ chối thao tác ghi gửi từ trang của site khác."""
    if request.method in ("GET", "HEAD"):
        return
    allowed = {"{0.scheme}://{0.netloc}".format(urlsplit(request.app.state.settings.app_url)), *request.app.state.settings.cors_origins}
    if request.headers.get("origin") not in allowed:
        raise ApiError(403, "This request did not come from Flowie.", "Forbidden")


async def open_portal(db: AsyncSession, portal_id: str, user_id: str) -> Any:
    row = (await db.execute(OPEN_PORTAL_SELECT_INTAKE_PORTALS, {"portal_id": portal_id, "user_id": user_id})).mappings().first()
    if not row:
        raise not_found()
    return row


def may_manage(row: Any) -> bool:
    """Workspace owners and administrators, and leads of the receiving team; never a read-only role.
    VI: Chủ và quản trị workspace, cùng trưởng nhóm của team tiếp nhận; không bao giờ là vai trò chỉ đọc.
    """
    return row["workspace_role"] in ("OWNER", "ADMIN") or (row["team_role"] == "LEAD" and row["workspace_role"] != "ADMIN_VIEWER")


def may_triage(row: Any) -> bool:
    """Members of the receiving team whose role writes. An administrator outside the team only reads:
    triage creates the team's issues.
    VI: Thành viên team tiếp nhận có vai trò được ghi. Quản trị ở ngoài team chỉ đọc: phân loại là tạo
    VI: issue của team.
    """
    return row["team_role"] in TEAM_WRITE_ROLES and row["workspace_role"] != "ADMIN_VIEWER"


def may_publish(row: Any) -> bool:
    # What other departments read is always released by a person.
    # VI: Nội dung phòng ban khác đọc luôn do người thật cho đăng.
    return may_triage(row) and row["team_role"] != "BOT"


async def managed_portal(db: AsyncSession, workspace_id: str, portal_id: str, user_id: str) -> Any:
    """A portal the caller may change. The workspace comes from the request and must be the portal's
    own, because the app-wide read-only check trusts it.
    VI: Cổng mà người gọi được thay đổi. Workspace lấy từ request và phải đúng là workspace của cổng, vì
    VI: lớp chặn chỉ đọc toàn app dựa vào nó.
    """
    row = (await db.execute(MANAGED_PORTAL_SELECT_INTAKE_PORTALS, {"workspace_id": workspace_id, "portal_id": portal_id, "user_id": user_id})).mappings().first()
    if not row:
        raise not_found()
    if not may_manage(row):
        raise ApiError(403, "Only a team lead or a workspace administrator can change this portal.", "Forbidden")
    return row


async def authorize_file(db: AsyncSession, entity_type: str, entity_id: str, user_id: str) -> None:
    if entity_type == "intake-portal":
        allowed = await db.execute(INTRO_FILE_ACCESS_SELECT_INTAKE_PORTALS, {"portal_id": entity_id, "user_id": user_id})
    else:
        allowed = await db.execute(FILE_ACCESS_SELECT_INTAKE_SUBMISSIONS, {"submission_id": entity_id, "user_id": user_id})
    if allowed.first() is None:
        raise ApiError(404, "Attachment not found.", "Not Found")
