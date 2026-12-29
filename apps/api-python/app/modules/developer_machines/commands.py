from __future__ import annotations

from sqlalchemy import text

START_INSERT_DEVELOPER_MACHINE_PAIRINGS = text("""INSERT INTO developer_machine_pairings
        (id,device_code_hash,user_code,machine_name,kind,os,expires_at,created_at)
        VALUES (:id,:hash,:code,:name,:kind,:os,:expires,:now)""")


# Pairings a day past their expiry are dropped whenever a new one starts.
# VI: Phiên ghép quá hạn một ngày bị xoá mỗi khi có phiên mới.
START_DELETE_DEVELOPER_MACHINE_PAIRINGS = text(
    "DELETE FROM developer_machine_pairings WHERE expires_at<:cutoff"
)


# Binds a still-valid, not yet approved pairing to the approving user.
# VI: Gắn phiên ghép còn hạn, chưa được duyệt, vào user duyệt nó.
APPROVE_UPDATE_DEVELOPER_MACHINE_PAIRINGS = text("""UPDATE developer_machine_pairings
        SET user_id=:user,approved_at=:now
        WHERE user_code=:code AND approved_at IS NULL AND expires_at>:now RETURNING id""")


EXCHANGE_UPDATE_DEVELOPER_MACHINE_PAIRINGS = text(
    "UPDATE developer_machine_pairings SET consumed_at=:now WHERE id=:id"
)


# Flowie Desktop is never the active machine: it runs flows, not `flowie-agent` jobs.
# VI: Flowie Desktop không bao giờ là máy active: nó chạy quy trình, không chạy job của `flowie-agent`.
EXCHANGE_INSERT_DEVELOPER_MACHINES = text("""INSERT INTO developer_machines
        (id,user_id,name,kind,os,prefix,token_hash,active_slot,created_at)
        VALUES (:id,:user,:name,:kind,:os,:prefix,:hash,
        CASE WHEN :desktop OR EXISTS (SELECT 1 FROM developer_machines
            WHERE user_id=:user AND active_slot IS NOT NULL) THEN NULL ELSE 1 END,:now)
        RETURNING *""")


RENAME_UPDATE_DEVELOPER_MACHINES = text("""UPDATE developer_machines SET name=:name
        WHERE id=:id AND user_id=:user AND revoked_at IS NULL RETURNING *""")


# Clears the user's other active machine first so the unique (user_id, active_slot) holds.
# VI: Bỏ active ở máy khác của user trước để giữ ràng buộc unique (user_id, active_slot).
ACTIVATE_CLEAR_DEVELOPER_MACHINES = text("""UPDATE developer_machines SET active_slot=NULL
        WHERE user_id=:user AND active_slot IS NOT NULL AND id<>:id""")


ACTIVATE_UPDATE_DEVELOPER_MACHINES = text("""UPDATE developer_machines SET active_slot=1
        WHERE id=:id AND user_id=:user AND kind='AGENT' AND revoked_at IS NULL RETURNING *""")


REVOKE_UPDATE_DEVELOPER_MACHINES = text("""UPDATE developer_machines SET revoked_at=:now,active_slot=NULL
        WHERE id=:id AND user_id=:user AND revoked_at IS NULL RETURNING name""")


AUDIT_INSERT_AUDIT_LOGS = text("""INSERT INTO audit_logs (id,workspace_id,actor_id,action,entity_type,entity_id,metadata,created_at)
        VALUES (:id,NULL,:user,:action,'developer-machine',:machine,CAST(:metadata AS jsonb),:now)""")


# Records one agent heartbeat; the WHERE re-checks revocation so a revoked machine writes nothing.
# VI: Ghi một heartbeat của agent; WHERE kiểm tra lại việc thu hồi để máy đã thu hồi không ghi được gì.
HEARTBEAT_UPDATE_DEVELOPER_MACHINES = text("""UPDATE developer_machines SET last_seen_at=:now,os=:os,
        agent_version=:agent,claude_version=:claude,claude_logged_in=:logged_in,repos=CAST(:repos AS jsonb)
        WHERE id=:id AND revoked_at IS NULL RETURNING active_slot""")
