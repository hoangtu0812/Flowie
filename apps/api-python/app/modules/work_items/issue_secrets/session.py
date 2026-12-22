"""Read and refresh the 30-minute secret-unlock window of an account (DTD-1831).

The window lives in ``issue_secret_unlocks`` keyed by account, not by browser session, so every
open tab sees the same state. Expiry is computed on read from ``unlocked_until``; a row whose
time has passed is treated exactly like no row at all.
VI: Đọc và làm mới phiên mở khối bí mật 30 phút của tài khoản (DTD-1831). Phiên nằm trong
VI: ``issue_secret_unlocks`` theo tài khoản chứ không theo phiên trình duyệt, nên mọi tab thấy
VI: cùng trạng thái. Hết hạn được tính lúc đọc từ ``unlocked_until``; dòng đã quá giờ được coi
VI: đúng như không có dòng nào.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from ....core.clock import utcnow
from .commands import (
    LOCK_ISSUE_SECRETS,
    REOPEN_ISSUE_SECRETS,
    UPSERT_ISSUE_SECRET_UNLOCK,
)
from .queries import SELECT_ISSUE_SECRET_UNLOCK

UNLOCK_DURATION = timedelta(minutes=30)


async def unlocked_until(db: AsyncSession, user_id: str) -> datetime | None:
    """Return the expiry while the window is still open, otherwise ``None``.

    VI: Trả thời điểm hết hạn khi phiên còn mở, ngược lại trả ``None``.
    """
    row = (
        (await db.execute(SELECT_ISSUE_SECRET_UNLOCK, {"user": user_id}))
        .mappings()
        .first()
    )
    if not row:
        return None
    until = row["unlocked_until"]
    return until if until > utcnow() else None


async def secret_unlocked(db: AsyncSession, user_id: str) -> bool:
    """Whether the account may read secret blocks right now.

    VI: Tài khoản có được đọc khối bí mật ngay lúc này hay không.
    """
    return (await unlocked_until(db, user_id)) is not None


async def unlock_account(
    db: AsyncSession, user_id: str, now: datetime | None = None
) -> datetime:
    """Start or refresh the account's 30-minute window and return the new expiry.

    The caller commits the transaction together with any verification state it touched.
    VI: Bắt đầu hoặc làm mới phiên 30 phút của tài khoản và trả thời điểm hết hạn mới. Người gọi
    commit transaction cùng với mọi trạng thái xác minh đã chạm tới.
    """
    # The column keeps millisecond precision, so truncate before adding the window to return
    # exactly the instant the database stores and returns.
    # VI: Cột chỉ giữ độ chính xác mili giây, nên cắt trước khi cộng thời hạn để trả đúng thời
    # VI: điểm mà cơ sở dữ liệu lưu và trả về.
    value = now or utcnow()
    verified_at = value.replace(microsecond=value.microsecond // 1000 * 1000)
    until = verified_at + UNLOCK_DURATION
    await db.execute(
        UPSERT_ISSUE_SECRET_UNLOCK,
        {"user": user_id, "until": until, "now": verified_at},
    )
    return until


async def lock_account(db: AsyncSession, user_id: str) -> None:
    """Close the account's window now, for every open tab, token and export (DTD-1843).

    VI: Đóng phiên của tài khoản ngay lúc này, cho mọi tab, token và lần xuất dữ liệu (DTD-1843).
    """
    await db.execute(LOCK_ISSUE_SECRETS, {"user": user_id, "now": utcnow()})


async def reopen_account(db: AsyncSession, user_id: str) -> datetime | None:
    """Reopen a window closed by ``lock_account`` without extending it past the verification.

    Returns ``None`` once 30 minutes have passed since the last verification.
    VI: Mở lại phiên đã đóng bằng ``lock_account`` mà không kéo dài quá hạn của lần xác minh.
    VI: Trả ``None`` khi đã quá 30 phút kể từ lần xác minh gần nhất.
    """
    return (
        await db.execute(
            REOPEN_ISSUE_SECRETS,
            {"user": user_id, "now": utcnow(), "window": UNLOCK_DURATION},
        )
    ).scalar_one_or_none()
