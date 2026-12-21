"""Read SQL statements for the secret-unlock window (DTD-1831).

VI: Các câu SQL đọc cho phiên mở khóa khối bí mật (DTD-1831).
"""

from sqlalchemy import text

SELECT_ISSUE_SECRET_UNLOCK = text(
    "SELECT unlocked_until FROM issue_secret_unlocks WHERE user_id=:user"
)
