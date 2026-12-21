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
