"""Read SQL statements of this package, kept in one place for schema review.

VI: Các câu SQL đọc của package này, gom một chỗ để rà khi schema đổi.
"""

from sqlalchemy import TextClause, text


def readable_recipients_select_n_sql(notification_scope) -> TextClause:
    return text(
        """WITH n AS (SELECT CAST(:workspace AS text) AS workspace_id,CAST(:entity_type AS text) AS entity_type,CAST(:entity_id AS text) AS entity_id,unnest(CAST(:users AS text[])) AS user_id)
        SELECT n.user_id FROM n WHERE """
        + notification_scope()
    )


def readable_records_select_notifications_sql(notification_scope) -> TextClause:
    return text(
        "SELECT n.id,n.workspace_id,n.user_id FROM notifications n WHERE n.id=ANY(CAST(:ids AS text[])) AND "
        + notification_scope()
    )


def _inbox_scope(notification_scope) -> str:
    return f'''workspace_id = :workspace_id AND user_id = :user_id
               AND {notification_scope(actor=':user_id')}
               AND (:include_snoozed OR snoozed_until IS NULL OR snoozed_until<=:now)'''


def list_notifications_select_notifications_sql(
    notification_scope, *, oldest: bool = False, unread_first: bool = False
) -> TextClause:
    order = ('(read_at IS NOT NULL),' if unread_first else '') + (
        'created_at ASC,id ASC' if oldest else 'created_at DESC,id DESC'
    )
    # LIMIT NULL returns every row, for callers that send no limit.
    # VI: LIMIT NULL trả mọi dòng, cho nơi gọi không gửi limit.
    return text(
        f'''SELECT id, workspace_id, user_id, type, entity_type, entity_id, data, read_at, created_at, snoozed_until
               FROM notifications n
               WHERE {_inbox_scope(notification_scope)}
               AND (NOT :unread_only OR read_at IS NULL)
               AND (CAST(:entity_type AS text) IS NULL OR entity_type = CAST(:entity_type AS text))
               ORDER BY {order}
               LIMIT CAST(:limit AS bigint)'''
    )


def unread_count_select_notifications_sql(notification_scope) -> TextClause:
    return text(
        f'SELECT count(*) FROM notifications n WHERE read_at IS NULL AND {_inbox_scope(notification_scope)}'
    )


NOTIFICATION_PREFERENCES_SELECT_NOTIFICATION_PREFERENCES = text(
    """SELECT team_issue_added, issue_completed, issue_added_to_triage
               FROM notification_preferences
               WHERE workspace_id = :workspace_id AND user_id = :user_id"""
)


def notification_exists_select_notifications_sql(notification_scope) -> TextClause:
    return text(
        f'''SELECT 1 FROM notifications n
                 WHERE id = :id AND workspace_id = :workspace_id AND user_id = :user_id AND {notification_scope(actor=':user_id')}'''
    )


def delivery_status_select_notification_email_deliveries_sql(notification_scope) -> TextClause:
    return text(f"""SELECT n.id AS "notificationId",e.attempts,e.delivered_at AS "deliveredAt",e.failed_at AS "failedAt",
        e.last_error_code AS "lastErrorCode",e.available_at AS "retryAt" FROM notification_email_deliveries e JOIN notifications n ON n.id=e.notification_id
        WHERE n.workspace_id=:workspace AND n.user_id=:user AND {notification_scope(actor=':user')} ORDER BY n.created_at DESC LIMIT 50""")


CHANNELS_SELECT_NOTIFICATION_PREFERENCES = text(
    "SELECT email_enabled,desktop_enabled,teams_enabled,ticket_email_enabled FROM notification_preferences WHERE workspace_id=:workspace AND user_id=:user"
)


DELIVER_ONE_SELECT_NOTIFICATIONS = text("""SELECT u.email,u.status,u.email_verified_at,w.id AS workspace_id,w.slug AS workspace_slug,p.email_enabled,
            p.ticket_email_enabled,wm.status AS membership_status,n.user_id,n.entity_type,n.entity_id,n.data,n.created_at,
            a.created_by AS ticket_owner,a.archived_at AS ticket_archived_at,
            s.number AS intake_number,ip.id AS intake_portal_id,ip.name AS intake_portal,
            (part.email_enabled AND part.removed_at IS NULL AND ip.archived_at IS NULL AND ip.status<>'closed') AS intake_email_enabled
            FROM notifications n JOIN users u ON u.id=n.user_id JOIN workspaces w ON w.id=n.workspace_id
            LEFT JOIN workspace_members wm ON wm.user_id=n.user_id AND wm.workspace_id=n.workspace_id
            LEFT JOIN notification_preferences p ON p.user_id=n.user_id AND p.workspace_id=n.workspace_id
            LEFT JOIN asks a ON n.entity_type='ticket' AND a.id=n.entity_id
            LEFT JOIN intake_submissions s ON n.entity_type='intake-submission' AND s.id=n.entity_id AND n.user_id IN (s.submitter_id,s.on_behalf_id)
            LEFT JOIN intake_portals ip ON ip.id=s.portal_id LEFT JOIN intake_participants part ON part.portal_id=ip.id AND part.user_id=n.user_id
            WHERE n.id=:id""")
