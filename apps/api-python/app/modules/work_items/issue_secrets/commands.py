"""Write SQL statements for the secret-unlock window (DTD-1831).

VI: Các câu SQL ghi cho phiên mở khóa khối bí mật (DTD-1831).
"""

from sqlalchemy import text

UPSERT_ISSUE_SECRET_UNLOCK = text(
    """INSERT INTO issue_secret_unlocks(user_id, unlocked_until, verified_at, updated_at)
    VALUES (:user, :until, :now, :now)
    ON CONFLICT(user_id) DO UPDATE SET
        unlocked_until=EXCLUDED.unlocked_until,
        verified_at=EXCLUDED.verified_at,
        updated_at=EXCLUDED.updated_at"""
)

# Locking keeps verified_at, so the account can reopen the rest of its verified 30 minutes.
# VI: Khóa lại vẫn giữ verified_at để tài khoản mở lại được phần còn lại của 30 phút đã xác minh.
LOCK_ISSUE_SECRETS = text(
    """UPDATE issue_secret_unlocks SET unlocked_until=:now, updated_at=:now
    WHERE user_id=:user AND unlocked_until>:now"""
)

REOPEN_ISSUE_SECRETS = text(
    """UPDATE issue_secret_unlocks
    SET unlocked_until=verified_at + CAST(:window AS interval), updated_at=:now
    WHERE user_id=:user AND verified_at + CAST(:window AS interval)>:now
    RETURNING unlocked_until"""
)
