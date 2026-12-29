"""Finding a colleague in the company's Microsoft directory, to send a request for them (DTD-2296).

The server asks Microsoft Graph as the application, so no token reaches a browser. That needs the
application permission User.Read.All with admin consent; without it only this search is refused.
VI: Tìm đồng nghiệp trong danh bạ Microsoft của công ty, để gửi yêu cầu hộ họ (DTD-2296). Server gọi
VI: Microsoft Graph với tư cách ứng dụng, nên không token nào tới trình duyệt. Việc này cần quyền
VI: application User.Read.All đã được quản trị chấp thuận; thiếu quyền thì chỉ việc tìm này bị từ chối.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from time import monotonic
from typing import Any

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.clock import utcnow
from ...core.errors import ApiError
from ...core.identifiers import cuid
from ..identity.commands import (
    UPSERT_MICROSOFT_USER_INSERT_USER_IDENTITIES as LINK_INSERT_USER_IDENTITIES,
)
from ..identity.queries import (
    UPSERT_MICROSOFT_USER_SELECT_USER_IDENTITIES as BY_ACCOUNT_SELECT_USER_IDENTITIES,
)
from ..identity.queries import (
    UPSERT_MICROSOFT_USER_SELECT_USER_IDENTITIES_2 as LINKED_SELECT_USER_IDENTITIES,
)
from ..sharepoint.graph import GRAPH, LOGIN
from .commands import NEW_PERSON_INSERT_USERS
from .queries import BY_EMAIL_SELECT_USERS

FIELDS = "id,displayName,mail,userPrincipalName,accountEnabled,userType"
OBJECT_ID = re.compile(r"[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")
SHOWN = 10
_tokens: dict[tuple[str, str], tuple[str, float]] = {}
ACCOUNT_LOCK = text("SELECT pg_advisory_xact_lock(hashtextextended('microsoft-account:' || :account, 0))")


@dataclass(frozen=True, slots=True)
class Person:
    object_id: str
    name: str
    email: str


def _not_allowed() -> ApiError:
    return ApiError(503, "Flowie cannot search the company directory yet. You can still send a request for yourself.", "Service Unavailable")


def _unreachable() -> ApiError:
    return ApiError(503, "The company directory does not answer right now. You can still send a request for yourself.", "Service Unavailable")


async def _token(http: httpx.AsyncClient, settings: Any) -> str:
    key = (settings.azure_ad_tenant_id, settings.azure_ad_client_id)
    known = _tokens.get(key)
    if known and known[1] > monotonic():
        return known[0]
    response = await http.post(
        f"{LOGIN}/{settings.azure_ad_tenant_id}/oauth2/v2.0/token",
        data={"grant_type": "client_credentials", "client_id": settings.azure_ad_client_id, "client_secret": settings.azure_ad_client_secret, "scope": "https://graph.microsoft.com/.default"},
    )
    response.raise_for_status()
    data = response.json()
    _tokens[key] = (data["access_token"], monotonic() + int(data["expires_in"]) - 300)
    return data["access_token"]


async def _read(settings: Any, path: str, params: dict[str, str]) -> dict[str, Any] | None:
    if not (settings.azure_ad_tenant_id and settings.azure_ad_client_id and settings.azure_ad_client_secret):
        raise _not_allowed()
    try:
        async with httpx.AsyncClient(timeout=10) as http:
            response = await http.get(f"{GRAPH}{path}", params=params, headers={"authorization": f"Bearer {await _token(http, settings)}", "consistencylevel": "eventual"})
        if response.status_code in (401, 403):
            # A token made before the permission was granted never gets it. VI: Token lấy trước khi được cấp quyền thì không bao giờ có quyền đó.
            _tokens.clear()
            raise _not_allowed()
        if response.status_code == 404:
            return None
        response.raise_for_status()
        return response.json()
    except (httpx.HTTPError, ValueError, KeyError) as error:
        raise _unreachable() from error


def _person(row: dict[str, Any]) -> Person | None:
    """An active account of the company itself, or None for a guest, a disabled account or one that
    cannot get email. Very old accounts have no userType; those are members.
    VI: Tài khoản nội bộ đang hoạt động, hoặc None nếu là khách, đã khoá hoặc không có email. Tài khoản
    VI: rất cũ không có userType; đó là tài khoản nội bộ.
    """
    if "accountEnabled" not in row or "userType" not in row:
        raise _not_allowed()
    login = str(row.get("userPrincipalName") or "")
    email = str(row.get("mail") or login).strip().lower()
    name = " ".join(str(row.get("displayName") or "").split())[:120]
    if row["accountEnabled"] is not True or row["userType"] == "Guest" or "#ext#" in login.lower() or "@" not in email or len(name) < 2:
        return None
    return Person(str(row["id"]).lower(), name, email)


async def search(settings: Any, words: str) -> list[Person]:
    # Graph refuses an ampersand here; a quote or backslash would end the clause.
    # VI: Graph không nhận dấu & ở đây; dấu nháy hoặc gạch chéo ngược sẽ kết thúc mệnh đề.
    plain = " ".join(re.sub(r'["\\&]', " ", words).split())
    if len(plain) < 2:
        return []
    clause = " OR ".join(f'"{field}:{plain}"' for field in ("displayName", "mail", "userPrincipalName"))
    found = await _read(settings, "/users", {"$search": clause, "$filter": "accountEnabled eq true", "$select": FIELDS, "$count": "true", "$top": "50"}) or {}
    return [person for person in map(_person, found.get("value", [])) if person][:SHOWN]


async def member(settings: Any, object_id: str) -> Person:
    """Reads the chosen person again: what a browser sends is only an id to look up.
    VI: Đọc lại người được chọn: thứ trình duyệt gửi lên chỉ là một id để tra.
    """
    row = await _read(settings, f"/users/{object_id}", {"$select": FIELDS}) if OBJECT_ID.fullmatch(object_id) else None
    person = _person(row) if row else None
    if person is None:
        raise ApiError(400, "Choose an active colleague from the list.", "Bad Request")
    return person


def account_key(settings: Any, object_id: str) -> str:
    return f"{settings.azure_ad_tenant_id.lower()}:{object_id}"


async def account_of(db: AsyncSession, settings: Any, person: Person) -> str:
    """The Flowie account of a person, made when they have none. It carries the key their first sign-in
    looks for, so they get this account and not a second one. The caller commits.
    VI: Tài khoản Flowie của một người, tạo mới khi chưa có. Tài khoản mang đúng khoá mà lần đăng nhập đầu
    VI: tìm tới, nên họ vào tài khoản này chứ không có tài khoản thứ hai. Nơi gọi tự commit.
    """
    key, now = account_key(settings, person.object_id), utcnow()
    await db.execute(ACCOUNT_LOCK, {"account": key})
    user = (await db.execute(BY_ACCOUNT_SELECT_USER_IDENTITIES, {"provider_account_id": key})).mappings().first()
    is_linked = user is not None
    if user is None:
        user = (await db.execute(BY_EMAIL_SELECT_USERS, {"email": person.email})).mappings().first()
        if user and (await db.execute(LINKED_SELECT_USER_IDENTITIES, {"id": user["id"]})).first():
            raise ApiError(409, "This person's email belongs to another Flowie account. Contact your administrator.", "Conflict")
    if user and user["status"] != "ACTIVE":
        raise ApiError(400, "Choose an active colleague from the list.", "Bad Request")
    user_id = user["id"] if user else cuid()
    if user is None:
        await db.execute(NEW_PERSON_INSERT_USERS, {"id": user_id, "email": person.email, "name": person.name, "now": now})
    if not is_linked:
        await db.execute(LINK_INSERT_USER_IDENTITIES, {"id": cuid(), "user_id": user_id, "provider_account_id": key, "email": person.email, "tenant_id": settings.azure_ad_tenant_id, "now": now})
    return user_id
