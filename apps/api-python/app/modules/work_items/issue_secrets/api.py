"""HTTP endpoints for viewing secret blocks in issue descriptions (DTD-1831, DTD-1843).

``GET /api/v1/account-security/secret-unlock`` tells the client whether the account is unlocked
and which proof the verification dialog should ask for. ``POST`` accepts the same proof as
account-security changes: the Flowie password (or a fresh Microsoft session for SSO-only
accounts) plus an authenticator/recovery code when MFA is enabled. Success refreshes the
30-minute window stored in ``issue_secret_unlocks``. ``DELETE`` closes the window at once, and
``POST .../reopen`` opens it again without proof while those 30 minutes still run.
VI: Endpoint HTTP để xem khối bí mật trong mô tả issue (DTD-1831). ``GET`` cho client biết tài
khoản đã mở khóa chưa và hộp thoại xác minh cần bằng chứng gì. ``POST`` nhận cùng bằng chứng như
thao tác bảo mật tài khoản: mật khẩu Flowie (hoặc phiên Microsoft mới trong 5 phút với tài khoản
chỉ dùng SSO) kèm mã ứng dụng xác thực/mã khôi phục khi đã bật MFA. Thành công làm mới phiên 30
phút lưu trong ``issue_secret_unlocks``. ``DELETE`` đóng phiên ngay, còn ``POST .../reopen`` mở
lại mà không cần bằng chứng khi 30 phút đó chưa hết.
"""

from __future__ import annotations

from typing import Literal

from fastapi import Depends, Request
from pydantic import BaseModel, Field

from ....core.utc_responses import UtcAPIRouter
from ....db.session import get_session
from ....services.auth_policy import microsoft_sign_in_enabled
from ...identity.auth import current_user
from ...identity.password_reset import limit_request
from ...identity.security.api import private_response
from ...identity.security.mfa.actions import locked_actor
from ...identity.security.mfa.proofs import consume_factor, first_factor, reject
from ...identity.security.mfa.repository import factor
from .session import lock_account, reopen_account, unlock_account, unlocked_until

router = UtcAPIRouter(tags=["issue-secrets"], dependencies=[Depends(private_response)])


class SecretVerification(BaseModel):
    # Password proof for accounts with Flowie password sign-in; ignored for Microsoft-only
    # accounts, which prove identity with a recent Microsoft session on the request.
    # VI: Bằng chứng mật khẩu cho tài khoản đăng nhập bằng mật khẩu Flowie; bỏ qua với tài khoản
    # VI: chỉ dùng Microsoft, vốn xác minh bằng phiên Microsoft gần đây trên request.
    password: str | None = Field(default=None, max_length=128)
    code: str | None = Field(default=None, max_length=128)
    kind: Literal["AUTHENTICATOR", "RECOVERY"] = "AUTHENTICATOR"


async def _account_limit(db, request: Request, user) -> None:
    # Shares the account-security brute-force guard pattern but a separate bucket so unlocking a
    # secret block never locks someone out of changing MFA settings and vice versa.
    # VI: Dùng cùng cơ chế chống dò tài khoản bảo mật nhưng giỏ riêng để mở khối bí mật không
    # VI: khóa luôn thao tác đổi MFA và ngược lại.
    await limit_request(
        db,
        request.app.state.settings.auth_jwt_secret,
        "issue-secrets-unlock",
        user["id"],
        20,
    )


@router.get("/api/v1/account-security/secret-unlock")
async def status(
    request: Request, user=Depends(current_user), db=Depends(get_session)
):
    configured = await factor(db, user["id"])
    until = await unlocked_until(db, user["id"])
    settings = request.app.state.settings
    return {
        "data": {
            "unlocked": until is not None,
            "unlockedUntil": until,
            "hasPassword": bool(user["password_hash"])
            and not microsoft_sign_in_enabled(settings),
            "mfaEnabled": bool(configured and configured["enabled_at"]),
        }
    }


@router.post("/api/v1/account-security/secret-unlock")
async def unlock(
    payload: SecretVerification,
    request: Request,
    user=Depends(current_user),
    db=Depends(get_session),
):
    settings = request.app.state.settings
    await _account_limit(db, request, user)
    locked = await locked_actor(db, user)
    configured = await factor(db, locked["id"], lock=True)
    mfa_enabled = bool(configured and configured["enabled_at"])
    await first_factor(db, locked, user, payload.password, request, settings)
    if mfa_enabled:
        if not payload.code or not await consume_factor(
            db, configured, locked["id"], payload.code, payload.kind, settings
        ):
            await reject(db, locked["id"], request, payload.kind)
    until = await unlock_account(db, locked["id"])
    await db.commit()
    return {"data": {"unlocked": True, "unlockedUntil": until}}


@router.delete("/api/v1/account-security/secret-unlock")
async def lock(user=Depends(current_user), db=Depends(get_session)):
    await lock_account(db, user["id"])
    await db.commit()
    return {"data": {"unlocked": False, "unlockedUntil": None}}


@router.post("/api/v1/account-security/secret-unlock/reopen")
async def reopen(user=Depends(current_user), db=Depends(get_session)):
    locked = await locked_actor(db, user)
    until = await reopen_account(db, locked["id"])
    await db.commit()
    return {"data": {"unlocked": until is not None, "unlockedUntil": until}}
