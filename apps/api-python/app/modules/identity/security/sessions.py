import hmac
import re
from base64 import urlsafe_b64encode
from datetime import timedelta
from secrets import token_urlsafe

import jwt

from ....core.clock import utcnow
from ....core.errors import ApiError
from ....core.identifiers import cuid, hash_token
from .commands import (
    CREATE_SESSION_INSERT_SESSIONS,
    LOGOUT_SESSION_UPDATE_SESSIONS,
    ROTATE_SESSION_UPDATE_SESSIONS,
    revoke_sessions_update_sessions_sql,
)
from .events import record_event, request_metadata
from .queries import (
    ACTIVE_IDENTITY_SELECT_SESSIONS,
    LOCK_ACCOUNT_SELECT_USERS,
    LOGOUT_SESSION_SELECT_SESSIONS,
    LOGOUT_SESSION_SELECT_SESSIONS_2,
    LOGOUT_SESSION_SELECT_USERS,
    ROTATE_SESSION_SELECT_SESSIONS,
    ROTATE_SESSION_SELECT_SESSIONS_2,
)

# How long the phone app may use the refresh token before the newest once more, after an answer was lost.
# VI: App điện thoại được dùng lại refresh token liền trước token mới nhất trong bao lâu, khi mất câu trả lời.
LOST_ANSWER = timedelta(seconds=60)
APP_REFRESH = re.compile(r"([a-z0-9]{1,64})\.([0-9]{1,9})\.[A-Za-z0-9_-]{43}")


def app_refresh_token(session, generation, settings):
    """The refresh token of a phone app's session after `generation` renewals (DTD-2471). It is computed,
    not drawn at random: the database keeps only hashes, and yet the same token must be given again when
    its answer was lost, and a true old token told from a made-up one.
    VI: Refresh token của phiên app điện thoại sau `generation` lần làm mới (DTD-2471). Nó được tính ra chứ
    VI: không lấy ngẫu nhiên: database chỉ giữ dạng băm, mà vẫn phải trả lại được đúng token đó khi mất câu
    VI: trả lời, và phân biệt được token cũ thật với token bịa.
    """
    proof = hmac.digest(
        settings.auth_jwt_secret.encode(), f"app-refresh:{session}:{generation}".encode(), "sha256"
    )
    return f"{session}.{generation}.{urlsafe_b64encode(proof).rstrip(b'=').decode()}"


def app_refresh_source(token, settings):
    """The session and generation of a token that `app_refresh_token` made; (None, None) for any other.
    VI: Phiên và số lần làm mới của token do `app_refresh_token` tạo; token khác thì là (None, None).
    """
    if found := APP_REFRESH.fullmatch(token):
        session, generation = found[1], int(found[2])
        if hmac.compare_digest(app_refresh_token(session, generation, settings), token):
            return session, generation
    return None, None


def expired():
    return ApiError(
        401, "Your session has expired. Please sign in again.", "Unauthorized"
    )


def decode_access(token, settings, *, verify_exp=True):
    try:
        claims = jwt.decode(
            token,
            settings.auth_jwt_secret,
            algorithms=["HS256"],
            audience="flowie-web",
            issuer="flowie",
            options={"require": ["sub", "sid", "ver", "iat", "exp"], "verify_exp": verify_exp},
        )
        if (
            claims.get("token_use") != "access"
            or not isinstance(claims["sub"], str)
            or not isinstance(claims["sid"], str)
            or type(claims["ver"]) is not int
        ):
            raise jwt.InvalidTokenError("Invalid access purpose or identity")
        return claims
    except (jwt.PyJWTError, TypeError, ValueError) as error:
        raise expired() from error


def access_token(user, session, settings):
    now = utcnow()
    return jwt.encode(
        {
            "sub": user["id"],
            "sid": session,
            "ver": user.get("auth_version", 0),
            "token_use": "access",
            "iss": "flowie",
            "aud": "flowie-web",
            "iat": now,
            "exp": now + timedelta(seconds=settings.auth_access_token_ttl_seconds),
        },
        settings.auth_jwt_secret,
        algorithm="HS256",
    )


async def active_identity(db, claims):
    row = (
        (
            await db.execute(
                ACTIVE_IDENTITY_SELECT_SESSIONS,
                {
                    "session": claims["sid"],
                    "user": claims["sub"],
                    "version": claims["ver"],
                    "now": utcnow(),
                },
            )
        )
        .mappings()
        .first()
    )
    return dict(row) if row else None


async def lock_account(db, identifier):
    row = (
        (
            await db.execute(
                LOCK_ACCOUNT_SELECT_USERS, {"id": identifier}
            )
        )
        .mappings()
        .first()
    )
    if row is None or row["status"] != "ACTIVE":
        raise expired()
    return dict(row)


async def create_session(
    db,
    user,
    request,
    settings,
    *,
    method="PASSWORD",
    authenticated_at=None,
    mfa_verified_at=None,
    app=False
):
    actual = await lock_account(db, user["id"])
    if actual["auth_version"] != user.get("auth_version", 0):
        raise expired()
    from .mfa.repository import factor

    configured = await factor(db, user["id"])
    if (
        configured
        and configured["enabled_at"]
        and (mfa_verified_at is None or mfa_verified_at < configured["enabled_at"])
    ):
        raise expired()
    identifier, now = cuid(), utcnow()
    refresh = app_refresh_token(identifier, 0, settings) if app else token_urlsafe(48)
    await db.execute(
        CREATE_SESSION_INSERT_SESSIONS,
        {
            "id": identifier,
            "user": user["id"],
            "hash": hash_token(refresh),
            **request_metadata(request),
            "expires": now + timedelta(days=settings.auth_refresh_token_ttl_days),
            "now": now,
            "method": method,
            "mfa": mfa_verified_at,
            "generation": 0 if app else None,
            "authenticated": authenticated_at
            or (now if method in {"PASSWORD", "REGISTRATION"} else None),
        },
    )
    await record_event(db, user["id"], "LOGIN_SUCCEEDED", method, request)
    return access_token(actual, identifier, settings), refresh


async def rotate_session(db, refresh, request, settings):
    """A new access and refresh token for an unused refresh token. The phone app may use the one before
    again within `LOST_ANSWER` and gets the same new token, so the session never has two that work. Any
    older use means that somebody else has a copy, and ends the session.
    VI: Access và refresh token mới cho một refresh token chưa dùng. App điện thoại được dùng lại token liền
    VI: trước trong `LOST_ANSWER` và nhận đúng token mới đã cấp, nên phiên không bao giờ có hai token cùng
    VI: dùng được. Dùng token cũ hơn nghĩa là có người khác giữ bản sao, và phiên bị kết thúc.
    """
    source, generation = app_refresh_source(refresh, settings)
    owner = (
        await db.execute(
            ROTATE_SESSION_SELECT_SESSIONS,
            {"hash": hash_token(refresh), "session": source},
        )
    ).scalar_one_or_none()
    if owner is None:
        raise expired()
    user = await lock_account(db, owner)
    now = utcnow()
    row = (
        (
            await db.execute(
                ROTATE_SESSION_SELECT_SESSIONS_2,
                {"hash": hash_token(refresh), "session": source, "user": owner, "now": now},
            )
        )
        .mappings()
        .first()
    )
    if row is None:
        raise expired()
    repeated = row["refresh_token_hash"] != hash_token(refresh)
    if repeated and (
        generation != row["refresh_generation"] - 1
        or now - row["refresh_rotated_at"] > LOST_ANSWER
    ):
        await db.execute(
            LOGOUT_SESSION_UPDATE_SESSIONS, {"id": row["id"], "user": owner, "now": now}
        )
        await record_event(db, owner, "SESSION_REVOKED", "REFRESH_REUSED", request)
        # The refusal below rolls back what is not committed. VI: Lời từ chối bên dưới hoàn lại những gì chưa commit.
        await db.commit()
        raise expired()
    from .mfa.repository import factor

    configured = await factor(db, owner)
    if (
        configured
        and configured["enabled_at"]
        and (
            row["mfa_verified_at"] is None
            or row["mfa_verified_at"] < configured["enabled_at"]
        )
    ):
        raise expired()
    if repeated:
        replacement = app_refresh_token(row["id"], row["refresh_generation"], settings)
        return access_token(user, row["id"], settings), replacement, user
    replacement = (
        token_urlsafe(48)
        if row["refresh_generation"] is None
        else app_refresh_token(row["id"], row["refresh_generation"] + 1, settings)
    )
    await db.execute(
        ROTATE_SESSION_UPDATE_SESSIONS,
        {
            "id": row["id"],
            "hash": hash_token(replacement),
            "now": now,
            "expires": now + timedelta(days=settings.auth_refresh_token_ttl_days),
        },
    )
    return access_token(user, row["id"], settings), replacement, user


async def revoke_sessions(db, user, request, *, identifier=None):
    await lock_account(db, user["id"])
    if (
        await active_identity(
            db,
            {"sub": user["id"], "sid": user["session_id"], "ver": user["auth_version"]},
        )
        is None
    ):
        raise expired()
    if identifier == user["session_id"]:
        raise ApiError(
            400, "Use sign out to revoke the current session.", "Bad Request"
        )
    predicate = "id=:id" if identifier else "id<>:session"
    rows = (
        (
            await db.execute(
                revoke_sessions_update_sessions_sql(predicate),
                {
                    "id": identifier,
                    "session": user["session_id"],
                    "user": user["id"],
                    "now": utcnow(),
                },
            )
        )
        .scalars()
        .all()
    )
    if identifier and not rows:
        raise ApiError(404, "Session not found.", "Not Found")
    if rows:
        await record_event(db, user["id"], "SESSION_REVOKED", "BROWSER", request)
    return rows


async def logout_session(db, request, settings, *, refresh=None):
    row = None
    # The phone app names its session by refresh token in the body; its cookies then decide nothing.
    # VI: App điện thoại chỉ ra phiên bằng refresh token trong thân; khi đó cookie không quyết định gì.
    token = None if refresh else request.cookies.get("flowie_access")
    if token:
        try:
            claims = decode_access(token, settings)
            row = (
                (
                    await db.execute(
                        LOGOUT_SESSION_SELECT_SESSIONS_2,
                        {"id": claims["sid"], "user": claims["sub"]},
                    )
                )
                .mappings()
                .first()
            )
        except ApiError:
            pass
    refresh = refresh or request.cookies.get("flowie_refresh")
    if row is None and refresh:
        row = (
            (
                await db.execute(
                    LOGOUT_SESSION_SELECT_SESSIONS,
                    # The app may not have the newest token when an answer was lost; any true one of the
                    # session ends it. VI: App có thể không có token mới nhất khi mất câu trả lời; token thật nào
                    # VI: của phiên cũng kết thúc được phiên.
                    {
                        "hash": hash_token(refresh),
                        "session": app_refresh_source(refresh, settings)[0],
                        "now": utcnow(),
                    },
                )
            )
            .mappings()
            .first()
        )
    if row is None:
        return None
    # A logout authorized before rotation still revokes the same stable device ID.
    await db.execute(
        LOGOUT_SESSION_SELECT_USERS, {"user": row["user_id"]}
    )
    changed = (
        await db.execute(
            LOGOUT_SESSION_UPDATE_SESSIONS,
            {"id": row["id"], "user": row["user_id"], "now": utcnow()},
        )
    ).scalar_one_or_none()
    if changed:
        await record_event(db, row["user_id"], "LOGGED_OUT", "BROWSER", request)
    return row["user_id"]
