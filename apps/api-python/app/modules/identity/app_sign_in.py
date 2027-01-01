"""Signing in to the phone app through the phone's own browser (DTD-2462).

The browser page /auth/app asks the signed-in person and posts a form here; the app gets a code through
its `flowie://` address and exchanges it, with the verifier only it knows (PKCE, S256), for a session of
its own. The app never sees a password or a browser cookie.

VI: Đăng nhập app điện thoại bằng trình duyệt của chính điện thoại (DTD-2462). Trang /auth/app hỏi người
VI: đang đăng nhập rồi gửi form tới đây; app nhận mã qua địa chỉ `flowie://` và đổi mã, kèm verifier chỉ
VI: app biết (PKCE, S256), lấy một phiên riêng. App không thấy mật khẩu hay cookie của trình duyệt.
"""

import re
from base64 import urlsafe_b64encode
from datetime import timedelta
from hashlib import sha256
from hmac import compare_digest
from secrets import token_urlsafe
from urllib.parse import urlencode, urlsplit

from fastapi import Depends, Form, Request
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.clock import utcnow
from ...core.errors import ApiError
from ...core.identifiers import cuid, hash_token
from ...core.utc_responses import UtcAPIRouter
from ...db.session import get_session
from .auth import (
    _authenticated_user,
    _first_workspace,
    _runtime_user,
    app_session_response,
    current_user,
)
from .password_reset import limit_request
from .security.commands import (
    CREATE_APP_CODE_DELETE_APP_SIGN_IN_CODES,
    CREATE_APP_CODE_INSERT_APP_SIGN_IN_CODES,
    EXCHANGE_APP_CODE_UPDATE_APP_SIGN_IN_CODES,
)
from .security.sessions import active_identity, create_session, lock_account

router = UtcAPIRouter(prefix="/api/v1/auth/app", tags=["app-sign-in"])

# The only address a code is ever sent to. A request cannot name another one.
# VI: Địa chỉ duy nhất mà mã được gửi tới. Yêu cầu không nêu được địa chỉ khác.
RETURN_ADDRESS = "flowie://signed-in"
CODE_TTL = timedelta(seconds=60)
# 32 bytes in base64url. The code, the verifier, its SHA-256 and the state all have this form.
# VI: 32 byte dạng base64url. Mã, verifier, SHA-256 của nó và state đều có dạng này.
TOKEN = r"^[A-Za-z0-9_-]{43}$"


class Exchange(BaseModel):
    code: str = Field(pattern=TOKEN)
    verifier: str = Field(pattern=TOKEN)


def well_formed(value: str) -> bool:
    return re.fullmatch(TOKEN, value) is not None


def refused() -> ApiError:
    # One answer for every code that cannot be used, so nobody learns whether it ever existed.
    # VI: Một câu trả lời cho mọi mã không dùng được, để không ai biết mã đó từng có thật hay không.
    return ApiError(400, "This sign-in cannot be completed. Start again in the app.", "Bad Request")


@router.post("/codes")
async def create_code(
    request: Request,
    challenge: str = Form(default=""),
    state: str = Form(default=""),
    db: AsyncSession = Depends(get_session),
) -> RedirectResponse:
    """Makes a code for the person who pressed "Allow" and sends the browser back to the app. It is a
    plain form with a redirect, never JSON, so no other page can read the code; every refusal goes back to
    the page, which says it in words.
    VI: Tạo mã cho người vừa bấm "Cho phép" và đưa trình duyệt về app. Đây là form thường kèm chuyển hướng,
    VI: không bao giờ là JSON, nên trang khác không đọc được mã; mọi lời từ chối quay về trang đó, nơi nói
    VI: bằng chữ.
    """
    settings = request.app.state.settings
    asked = {"challenge": challenge, "state": state} if well_formed(challenge) and well_formed(state) else {}
    try:
        # SameSite=Lax still lets a sibling subdomain post this form, so only Flowie's own origin may;
        # a missing or `null` Origin is refused as well.
        # VI: SameSite=Lax vẫn cho tên miền con khác gửi form này, nên chỉ nhận đúng origin của Flowie;
        # VI: thiếu Origin hoặc Origin là `null` cũng bị từ chối.
        if not asked or request.headers.get("origin") != "{0.scheme}://{0.netloc}".format(urlsplit(settings.app_url)):
            raise refused()
        user = await current_user(request, db)
        await limit_request(db, settings.auth_jwt_secret, "app-sign-in-code", user["id"], settings.auth_login_account_limit)
        code, now = token_urlsafe(32), utcnow()
        await db.execute(CREATE_APP_CODE_DELETE_APP_SIGN_IN_CODES, {"now": now})
        await db.execute(
            CREATE_APP_CODE_INSERT_APP_SIGN_IN_CODES,
            {
                "id": cuid(),
                "hash": hash_token(code),
                "challenge": challenge,
                "user": user["id"],
                "session": user["session_id"],
                "version": user["auth_version"],
                "expires": now + CODE_TTL,
                "now": now,
            },
        )
        await db.commit()
        address = f"{RETURN_ADDRESS}?{urlencode({'code': code, 'state': state})}"
    except ApiError as error:
        reason = {401: "expired", 429: "limit"}.get(error.status_code, "refused")
        address = f"{settings.app_url}/auth/app?{urlencode({**asked, 'error': reason})}"
    return RedirectResponse(address, status_code=303, headers={"Cache-Control": "private, no-store"})


@router.post("/token")
async def exchange_code(payload: Exchange, request: Request, db: AsyncSession = Depends(get_session)) -> JSONResponse:
    """Gives the app a session of its own for an unused code and the verifier of its challenge.
    VI: Cho app một phiên riêng khi có mã chưa dùng và verifier của challenge đã gửi.
    """
    settings = request.app.state.settings
    # Many people may share one address, so this is as wide as password sign-in: a 256-bit code used once
    # is what stops guessing. It commits, so it comes before the code is spent.
    # VI: Nhiều người có thể chung một địa chỉ, nên mức này rộng như đăng nhập bằng mật khẩu: mã 256 bit
    # VI: dùng một lần mới là thứ chặn việc đoán. Hàm này tự commit, nên gọi trước khi tiêu mã.
    await limit_request(db, settings.auth_jwt_secret, "app-sign-in-token", request.client.host if request.client else "unknown", settings.auth_login_ip_limit)
    row = (
        (await db.execute(EXCHANGE_APP_CODE_UPDATE_APP_SIGN_IN_CODES, {"hash": hash_token(payload.code), "now": utcnow()}))
        .mappings()
        .first()
    )
    # Committed before any check below: a refusal rolls its transaction back, and would give the code back.
    # VI: Commit trước mọi kiểm tra bên dưới: lời từ chối hoàn lại giao dịch, và sẽ trả mã về chưa dùng.
    await db.commit()
    proof = urlsafe_b64encode(sha256(payload.verifier.encode()).digest()).rstrip(b"=").decode()
    if row is None or not compare_digest(proof, row["challenge"]):
        raise refused()
    try:
        # The lock makes a revoked session, a locked account or a changed password either win here or wait.
        # VI: Khoá này khiến việc thu hồi phiên, khoá tài khoản hay đổi mật khẩu hoặc có hiệu lực ở đây,
        # VI: hoặc phải chờ.
        await lock_account(db, row["user_id"])
        browser = await active_identity(db, {"sid": row["session_id"], "sub": row["user_id"], "ver": row["auth_version"]})
        if browser is None:
            raise refused()
        # How and when the person proved who they are is the browser's; an account with two steps is
        # refused here, and at each refresh, without the time of its second step.
        # VI: Cách và lúc người dùng xác minh danh tính lấy từ phiên trình duyệt; tài khoản hai lớp bị từ
        # VI: chối ở đây, và ở mỗi lần làm mới, nếu thiếu thời điểm của bước thứ hai.
        access, refresh = await create_session(
            db,
            browser,
            request,
            settings,
            method=browser["session_auth_method"],
            authenticated_at=browser["session_authenticated_at"],
            mfa_verified_at=browser["session_mfa_verified_at"],
            app=True,
        )
    except ApiError as error:
        raise refused() from error
    user = _runtime_user(browser, settings)
    data = {"user": _authenticated_user(user), "workspace": await _first_workspace(db, user["id"])}
    await db.commit()
    return app_session_response(access, refresh, data)
