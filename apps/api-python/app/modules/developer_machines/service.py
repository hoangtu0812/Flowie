"""Developer machines: computers a user pairs with Flowie so AI coding work can run on them.

A machine pairs through a device-code flow: the agent on the computer starts a pairing and
shows a short user code, the signed-in user confirms that code in Flowie, and the agent then
exchanges its secret device code for a machine token (`flowie_machine_...`) exactly once. Only
the SHA-256 of the token is stored. A user may pair many machines but only one is active for
running code; the unique (user_id, active_slot) index enforces that in the database.
VI: Máy developer: máy tính user ghép với Flowie để việc code bằng AI chạy trên đó.
VI: Máy ghép theo luồng device code: agent trên máy mở phiên ghép và hiện mã ngắn, user đã
VI: đăng nhập xác nhận mã đó trong Flowie, rồi agent đổi device code bí mật lấy machine token
VI: (`flowie_machine_...`) đúng một lần. Chỉ lưu SHA-256 của token. Một user ghép được nhiều
VI: máy nhưng chỉ một máy active để chạy code; index unique (user_id, active_slot) bảo đảm điều
VI: đó ngay trong database.
"""

from __future__ import annotations

import json
import re
from datetime import timedelta
from secrets import choice, token_urlsafe
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.clock import utcnow
from ...core.errors import ApiError
from ...core.identifiers import cuid, hash_token
from ..identity.password_reset import limit_request
from .commands import (
    ACTIVATE_CLEAR_DEVELOPER_MACHINES,
    ACTIVATE_UPDATE_DEVELOPER_MACHINES,
    APPROVE_UPDATE_DEVELOPER_MACHINE_PAIRINGS,
    AUDIT_INSERT_AUDIT_LOGS,
    EXCHANGE_INSERT_DEVELOPER_MACHINES,
    EXCHANGE_UPDATE_DEVELOPER_MACHINE_PAIRINGS,
    RENAME_UPDATE_DEVELOPER_MACHINES,
    REVOKE_UPDATE_DEVELOPER_MACHINES,
    START_DELETE_DEVELOPER_MACHINE_PAIRINGS,
    START_INSERT_DEVELOPER_MACHINE_PAIRINGS,
)
from .queries import (
    AUTHENTICATE_SELECT_DEVELOPER_MACHINES,
    EXCHANGE_SELECT_DEVELOPER_MACHINE_PAIRINGS,
    LIST_SELECT_DEVELOPER_MACHINES,
    LOOKUP_SELECT_DEVELOPER_MACHINE_PAIRINGS,
)

TOKEN_PREFIX = "flowie_machine_"
PAIRING_TTL = timedelta(minutes=10)
POLL_SECONDS = 5
# A machine counts as online while its last heartbeat is younger than this (heartbeats every 30 s).
# VI: Máy được coi là online khi heartbeat gần nhất chưa quá mốc này (heartbeat mỗi 30 giây).
ONLINE_WINDOW = timedelta(seconds=90)
# No 0/O or 1/I so a code read aloud or retyped from a terminal is not mistaken.
# VI: Bỏ 0/O và 1/I để mã đọc to hoặc gõ lại từ terminal không bị nhầm.
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


class PairingStart(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=80)
    os: str | None = Field(default=None, max_length=40)
    kind: Literal["AGENT", "DESKTOP"] = "AGENT"


class PairingCode(BaseModel):
    model_config = ConfigDict(extra="forbid")
    userCode: str = Field(min_length=8, max_length=16)


class PairingExchange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    deviceCode: str = Field(min_length=20, max_length=128)


class MachineRename(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=80)


def canonical_repo_url(value: str) -> str | None:
    """Turns a git remote into `host/path` without scheme, credentials or `.git`, so HTTPS and SSH
    remotes of one repository compare equal; Azure DevOps SSH (`ssh.dev.azure.com:v3/o/p/r`) maps to
    its HTTPS form `dev.azure.com/o/p/_git/r`. Returns None for anything that is not a remote URL,
    such as a local path. `flowie-agent` applies the same rules before it sends a remote.
    VI: Đổi git remote thành `host/path`, bỏ scheme, thông tin đăng nhập và `.git`, để remote HTTPS
    VI: và SSH của cùng một repo so khớp được; SSH Azure DevOps (`ssh.dev.azure.com:v3/o/p/r`) đổi về
    VI: dạng HTTPS `dev.azure.com/o/p/_git/r`. Trả None với thứ không phải remote URL, như đường dẫn
    VI: local. `flowie-agent` áp dụng đúng các quy tắc này trước khi gửi remote."""
    text_value = value.strip()
    match = re.fullmatch(r"(?:[a-z+]+://)?(?:[^@/]+@)?([A-Za-z0-9.-]+\.[A-Za-z]{2,})(?::\d+)?[:/](.+)", text_value)
    if not match:
        return None
    host, path = match.group(1).lower(), match.group(2).strip("/")
    path = path[:-4] if path.endswith(".git") else path
    if host == "ssh.dev.azure.com" and path.startswith("v3/") and path.count("/") == 3:
        _, org, project, repo = path.split("/")
        host, path = "dev.azure.com", f"{org}/{project}/_git/{repo}"
    return f"{host}/{path}" if path and ".." not in path else None


class Heartbeat(BaseModel):
    """What `flowie-agent` reports every 30 s. Local folder paths are never sent, only remotes.
    VI: Những gì `flowie-agent` báo mỗi 30 giây. Không bao giờ gửi đường dẫn thư mục local, chỉ remote."""

    model_config = ConfigDict(extra="forbid")
    type: str = Field(pattern="^heartbeat$")
    os: str | None = Field(default=None, max_length=40)
    agentVersion: str | None = Field(default=None, max_length=40)
    claudeVersion: str | None = Field(default=None, max_length=80)
    claudeLoggedIn: bool = False
    repos: list[str] = Field(default_factory=list, max_length=50)
    # Agents that can run jobs say so; older agents leave it false and are never offered work.
    # VI: Agent chạy được job thì báo; agent cũ để false và không bao giờ được mời việc.
    canRun: bool = False
    jobs: list[str] = Field(default_factory=list, max_length=5)

    def repo_urls(self) -> list[str]:
        urls = [canonical_repo_url(item[:300]) for item in self.repos]
        return sorted({url for url in urls if url})


def normalize_code(value: str) -> str:
    """Accepts `abcd-efgh`, `ABCDEFGH` or spaced input and returns `ABCD-EFGH`.
    VI: Nhận `abcd-efgh`, `ABCDEFGH` hoặc có khoảng trắng và trả về `ABCD-EFGH`."""
    raw = re.sub(r"[^A-Z0-9]", "", value.upper())
    if len(raw) != 8 or any(ch not in CODE_ALPHABET for ch in raw):
        raise ApiError(400, "Enter the 8-character code shown by the Flowie agent.", "Bad Request")
    return f"{raw[:4]}-{raw[4:]}"


def present(row, now=None) -> dict:
    now = now or utcnow()
    seen = row["last_seen_at"]
    return {
        "id": row["id"],
        "name": row["name"],
        "kind": row["kind"],
        "os": row["os"],
        "agentVersion": row["agent_version"],
        "claudeVersion": row["claude_version"],
        "claudeLoggedIn": row["claude_logged_in"],
        "repos": row["repos"] or [],
        "prefix": row["prefix"],
        "active": row["active_slot"] is not None,
        "online": bool(seen and now - seen < ONLINE_WINDOW),
        "lastSeenAt": seen,
        "createdAt": row["created_at"],
    }


async def _audit(db: AsyncSession, user_id: str, action: str, machine_id: str, name: str) -> None:
    await db.execute(
        AUDIT_INSERT_AUDIT_LOGS,
        {
            "id": cuid(), "user": user_id, "action": action, "machine": machine_id,
            "metadata": json.dumps({"name": name}), "now": utcnow(),
        },
    )


async def list_machines(db: AsyncSession, user: dict) -> list[dict]:
    now = utcnow()
    rows = await db.execute(LIST_SELECT_DEVELOPER_MACHINES, {"user": user["id"]})
    return [present(row, now) for row in rows.mappings()]


async def rename(db: AsyncSession, user: dict, machine_id: str, payload: MachineRename) -> dict:
    name = payload.name.strip()
    if not name:
        raise ApiError(400, "A machine name is required.", "Bad Request")
    row = (
        await db.execute(RENAME_UPDATE_DEVELOPER_MACHINES, {"id": machine_id, "user": user["id"], "name": name})
    ).mappings().first()
    if not row:
        raise ApiError(404, "Machine not found.", "Not Found")
    await db.commit()
    return present(row)


async def activate(db: AsyncSession, user: dict, machine_id: str) -> dict:
    """Makes this machine the user's only active one; the previous active machine stops taking work.
    VI: Đặt máy này thành máy active duy nhất của user; máy active trước đó thôi nhận việc."""
    params = {"id": machine_id, "user": user["id"]}
    try:
        await db.execute(ACTIVATE_CLEAR_DEVELOPER_MACHINES, params)
        row = (await db.execute(ACTIVATE_UPDATE_DEVELOPER_MACHINES, params)).mappings().first()
    except IntegrityError as error:
        # A concurrent activation for the same user won the unique (user_id, active_slot) race.
        # VI: Một lần kích hoạt đồng thời của cùng user đã thắng ràng buộc unique (user_id, active_slot).
        await db.rollback()
        raise ApiError(409, "Another machine was activated at the same time. Reload and try again.", "Conflict") from error
    if not row:
        await db.rollback()
        raise ApiError(404, "Machine not found.", "Not Found")
    await _audit(db, user["id"], "developer_machine.activated", machine_id, row["name"])
    await db.commit()
    return present(row)


async def revoke(db: AsyncSession, user: dict, machine_id: str) -> None:
    row = (
        await db.execute(
            REVOKE_UPDATE_DEVELOPER_MACHINES, {"id": machine_id, "user": user["id"], "now": utcnow()}
        )
    ).first()
    if not row:
        raise ApiError(404, "Machine not found.", "Not Found")
    # Imported here: flow_teams itself builds on this module. VI: Import tại đây: chính flow_teams dựa trên module này.
    from ..flow_teams.service import revoked

    await revoked(db, machine_id)
    await _audit(db, user["id"], "developer_machine.revoked", machine_id, row[0])
    await db.commit()


async def start_pairing(
    db: AsyncSession, secret: str, client_ip: str, app_url: str, payload: PairingStart
) -> dict:
    """Unauthenticated: the agent asks for a pairing. Limited per IP because anyone can call it.
    VI: Không cần đăng nhập: agent xin phiên ghép. Giới hạn theo IP vì ai cũng gọi được."""
    await limit_request(db, secret, "machine-pairing-ip", client_ip, 30)
    name = payload.name.strip() or "Developer machine"
    now, device_code = utcnow(), token_urlsafe(32)
    await db.execute(START_DELETE_DEVELOPER_MACHINE_PAIRINGS, {"cutoff": now - timedelta(days=1)})
    for _ in range(5):
        raw = "".join(choice(CODE_ALPHABET) for _ in range(8))
        code = f"{raw[:4]}-{raw[4:]}"
        try:
            async with db.begin_nested():
                await db.execute(
                    START_INSERT_DEVELOPER_MACHINE_PAIRINGS,
                    {
                        "id": cuid(), "hash": hash_token(device_code), "code": code, "name": name, "kind": payload.kind,
                        "os": payload.os, "expires": now + PAIRING_TTL, "now": now,
                    },
                )
            break
        except IntegrityError:
            continue
    else:
        raise ApiError(503, "Could not start pairing. Try again.", "Service Unavailable")
    await db.commit()
    return {
        "deviceCode": device_code,
        "userCode": code,
        "verificationUrl": f"{app_url}/pair-machine?code={code}",
        "expiresIn": int(PAIRING_TTL.total_seconds()),
        "interval": POLL_SECONDS,
    }


async def lookup_pairing(db: AsyncSession, secret: str, user: dict, user_code: str) -> dict:
    """Shows the signed-in user which machine asked before they approve it.
    VI: Cho user đã đăng nhập thấy máy nào xin ghép trước khi duyệt."""
    await limit_request(db, secret, "machine-pairing-user", user["id"], 30)
    row = (
        await db.execute(LOOKUP_SELECT_DEVELOPER_MACHINE_PAIRINGS, {"code": normalize_code(user_code), "now": utcnow()})
    ).mappings().first()
    if not row:
        raise ApiError(404, "This code is unknown, already used or expired.", "Not Found")
    return {"machineName": row["machine_name"], "kind": row["kind"], "os": row["os"], "expiresAt": row["expires_at"], "createdAt": row["created_at"]}


async def approve_pairing(db: AsyncSession, secret: str, user: dict, user_code: str) -> None:
    await limit_request(db, secret, "machine-pairing-user", user["id"], 30)
    row = (
        await db.execute(
            APPROVE_UPDATE_DEVELOPER_MACHINE_PAIRINGS,
            {"code": normalize_code(user_code), "user": user["id"], "now": utcnow()},
        )
    ).first()
    if not row:
        raise ApiError(404, "This code is unknown, already used or expired.", "Not Found")
    await db.commit()


async def exchange_pairing(db: AsyncSession, device_code: str) -> dict:
    """Agent polling: `pending` until approved, then the machine token once; gone codes are 410.
    VI: Agent poll: `pending` đến khi được duyệt, rồi trả machine token một lần; mã hết hiệu lực trả 410."""
    now = utcnow()
    pairing = (
        await db.execute(EXCHANGE_SELECT_DEVELOPER_MACHINE_PAIRINGS, {"hash": hash_token(device_code)})
    ).mappings().first()
    if not pairing or pairing["consumed_at"] or pairing["expires_at"] <= now:
        await db.rollback()
        raise ApiError(410, "The pairing expired or was already used. Run `flowie-agent login` again.", "Gone")
    if not pairing["approved_at"]:
        await db.rollback()
        return {"status": "pending"}
    token = f"{TOKEN_PREFIX}{token_urlsafe(32)}"
    machine = (
        await db.execute(
            EXCHANGE_INSERT_DEVELOPER_MACHINES,
            {
                "id": cuid(), "user": pairing["user_id"], "name": pairing["machine_name"], "os": pairing["os"],
                "kind": pairing["kind"], "desktop": pairing["kind"] == "DESKTOP",
                "prefix": token[:22], "hash": hash_token(token), "now": now,
            },
        )
    ).mappings().one()
    await db.execute(EXCHANGE_UPDATE_DEVELOPER_MACHINE_PAIRINGS, {"id": pairing["id"], "now": now})
    await _audit(db, pairing["user_id"], "developer_machine.paired", machine["id"], machine["name"])
    await db.commit()
    return {"status": "approved", "token": token, "machine": present(machine, now)}


async def authenticate(db: AsyncSession, token: str) -> dict:
    """Returns the machine row for a machine token, or 401 when it is unknown or revoked.
    VI: Trả bản ghi máy cho machine token, hoặc 401 khi token không tồn tại hoặc đã bị thu hồi."""
    if not token.startswith(TOKEN_PREFIX) or len(token) > 128:
        raise ApiError(401, "Invalid machine token.", "Unauthorized")
    row = (await db.execute(AUTHENTICATE_SELECT_DEVELOPER_MACHINES, {"hash": hash_token(token)})).mappings().first()
    if not row:
        raise ApiError(401, "The machine token is invalid or revoked.", "Unauthorized")
    return dict(row)
