from __future__ import annotations

from sqlalchemy import text

LIST_SELECT_DEVELOPER_MACHINES = text("""SELECT * FROM developer_machines
        WHERE user_id=:user AND revoked_at IS NULL ORDER BY created_at""")


LOOKUP_SELECT_DEVELOPER_MACHINE_PAIRINGS = text("""SELECT machine_name,kind,os,expires_at,created_at
        FROM developer_machine_pairings
        WHERE user_code=:code AND approved_at IS NULL AND expires_at>:now""")


# Locks the pairing so two polls cannot both exchange it for a token.
# VI: Khoá phiên ghép để hai lần poll không cùng đổi được token.
EXCHANGE_SELECT_DEVELOPER_MACHINE_PAIRINGS = text("""SELECT * FROM developer_machine_pairings
        WHERE device_code_hash=:hash FOR UPDATE""")


# A machine token works only while the machine is not revoked and its owner is ACTIVE.
# VI: Machine token chỉ dùng được khi máy chưa bị thu hồi và chủ máy còn ACTIVE.
AUTHENTICATE_SELECT_DEVELOPER_MACHINES = text("""SELECT m.* FROM developer_machines m
        JOIN users u ON u.id=m.user_id
        WHERE m.token_hash=:hash AND m.revoked_at IS NULL AND u.status='ACTIVE'""")
