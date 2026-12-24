"""Read SQL statements of this package, kept in one place for schema review.

VI: Các câu SQL đọc của package này, gom một chỗ để rà khi schema đổi.
"""

from sqlalchemy import text

# Who may open the pages of a portal: someone who joined and was not removed, a member of the
# receiving team, or a workspace owner/administrator. A closed or archived portal opens for nobody.
# VI: Ai mở được các trang của cổng: người đã tham gia và chưa bị gỡ, thành viên team tiếp nhận, hoặc
# VI: chủ/quản trị workspace. Cổng đã đóng hay lưu trữ thì không ai mở được.
_OPEN_TO_USER = """p.archived_at IS NULL AND p.status <> 'closed' AND (
        EXISTS(SELECT 1 FROM intake_participants ip WHERE ip.portal_id = p.id AND ip.user_id = :user_id AND ip.removed_at IS NULL)
        OR EXISTS(SELECT 1 FROM workspace_members wm LEFT JOIN team_members tm ON tm.user_id = wm.user_id AND tm.team_id = p.team_id
            WHERE wm.workspace_id = p.workspace_id AND wm.user_id = :user_id AND wm.status = 'ACTIVE'
            AND (tm.user_id IS NOT NULL OR wm.role IN ('OWNER','ADMIN','ADMIN_VIEWER'))))"""

HAS_MICROSOFT_IDENTITY_SELECT_USER_IDENTITIES = text(
    "SELECT 1 FROM user_identities WHERE user_id = :user_id AND provider = 'MICROSOFT' LIMIT 1"
)


JOIN_SELECT_INTAKE_PORTALS = text(
    "SELECT id, workspace_id FROM intake_portals WHERE share_token = :token AND archived_at IS NULL AND status <> 'closed'"
)


OPEN_PORTAL_SELECT_INTAKE_PORTALS = text(f"SELECT p.* FROM intake_portals p WHERE p.id = :portal_id AND {_OPEN_TO_USER}")


LIST_PORTALS_SELECT_INTAKE_PORTALS = text(
    f"SELECT p.id, p.name, p.status FROM intake_portals p WHERE {_OPEN_TO_USER} ORDER BY p.created_at DESC, p.id"
)


LAST_DEPARTMENT_SELECT_INTAKE_SUBMISSIONS = text(
    "SELECT department FROM intake_submissions WHERE submitter_id = :user_id ORDER BY created_at DESC, id LIMIT 1"
)


LIST_PENDING_SELECT_INTAKE_SUBMISSIONS = text("""SELECT s.number, s.department, s.state, s.created_at, s.submitter_id = :user_id AS mine
    FROM intake_submissions s WHERE s.portal_id = :portal_id AND s.state IN ('new','reviewing','waiting')
    AND (CAST(:before AS integer) IS NULL OR s.number < :before) ORDER BY s.number DESC LIMIT :limit""")


BY_CLIENT_KEY_SELECT_INTAKE_SUBMISSIONS = text(
    "SELECT id, portal_id, number FROM intake_submissions WHERE submitter_id = :user_id AND client_key = :client_key"
)


LIST_MINE_SELECT_INTAKE_SUBMISSIONS = text("""SELECT s.number, s.state, s.created_at, s.updated_at, left(s.content, 2000) AS content
    FROM intake_submissions s WHERE s.portal_id = :portal_id AND s.submitter_id = :user_id ORDER BY s.number DESC""")


MINE_SELECT_INTAKE_SUBMISSIONS = text(
    "SELECT * FROM intake_submissions WHERE portal_id = :portal_id AND number = :number AND submitter_id = :user_id"
)


LOCK_MINE_SELECT_INTAKE_SUBMISSIONS = text(
    "SELECT * FROM intake_submissions WHERE portal_id = :portal_id AND number = :number AND submitter_id = :user_id FOR UPDATE"
)


HAS_WORK_SELECT_INTAKE_RESULTS = text(
    "SELECT 1 FROM intake_results WHERE submission_id = :submission_id AND item_id IS NOT NULL LIMIT 1"
)


# What someone wrote comes before the change of state it caused, which carries the same time.
# VI: Điều người dùng viết đứng trước thay đổi trạng thái do nó gây ra, vốn có cùng mốc giờ.
MESSAGES_SELECT_INTAKE_MESSAGES = text("""SELECT m.id, m.kind, m.content, m.data, m.created_at, m.author_id, u.name AS author_name
    FROM intake_messages m LEFT JOIN users u ON u.id = m.author_id WHERE m.submission_id = :submission_id ORDER BY m.created_at, m.kind = 'event', m.id""")


FILES_SELECT_ATTACHMENTS = text("""SELECT id, filename, mime_type, size FROM attachments
    WHERE entity_type = 'intake-submission' AND entity_id = :submission_id ORDER BY created_at, id""")


# A file of a submission opens for its submitter while the portal is open to them, and for the
# receiving team and workspace administrators whatever the portal's state.
# VI: Tệp của bài gửi mở được cho người gửi khi cổng còn mở với họ, và cho team tiếp nhận cùng quản
# VI: trị workspace dù cổng ở trạng thái nào.
FILE_ACCESS_SELECT_INTAKE_SUBMISSIONS = text(f"""SELECT 1 FROM intake_submissions s JOIN intake_portals p ON p.id = s.portal_id
    WHERE s.id = :submission_id AND ((s.submitter_id = :user_id AND {_OPEN_TO_USER})
        OR (p.archived_at IS NULL AND EXISTS(SELECT 1 FROM workspace_members wm LEFT JOIN team_members tm ON tm.user_id = wm.user_id AND tm.team_id = p.team_id
            WHERE wm.workspace_id = p.workspace_id AND wm.user_id = :user_id AND wm.status = 'ACTIVE'
            AND (tm.user_id IS NOT NULL OR wm.role IN ('OWNER','ADMIN','ADMIN_VIEWER')))))""")


RECENT_NOTICE_SELECT_NOTIFICATIONS = text("""SELECT 1 FROM notifications
    WHERE workspace_id = :workspace_id AND entity_type = 'intake' AND entity_id = :portal_id AND type = 'intake.submitted' AND created_at > :since LIMIT 1""")


_MANAGED_PORTAL = """FROM intake_portals p JOIN teams t ON t.id = p.team_id
    JOIN workspace_members wm ON wm.workspace_id = p.workspace_id AND wm.user_id = :user_id AND wm.status = 'ACTIVE'
    LEFT JOIN team_members tm ON tm.team_id = p.team_id AND tm.user_id = wm.user_id
    WHERE p.workspace_id = :workspace_id AND p.archived_at IS NULL
    AND (tm.user_id IS NOT NULL OR wm.role IN ('OWNER','ADMIN','ADMIN_VIEWER'))"""


MANAGED_PORTAL_SELECT_INTAKE_PORTALS = text(
    f"SELECT p.*, t.name AS team_name, wm.role AS workspace_role, tm.role AS team_role {_MANAGED_PORTAL} AND p.id = :portal_id"
)


LIST_MANAGED_SELECT_INTAKE_PORTALS = text(f"""SELECT p.*, t.name AS team_name, wm.role AS workspace_role, tm.role AS team_role,
    (SELECT count(*) FROM intake_submissions s WHERE s.portal_id = p.id) AS submissions,
    (SELECT count(*) FROM intake_submissions s WHERE s.portal_id = p.id AND s.state = 'new') AS waiting,
    (SELECT count(*) FROM intake_participants ip WHERE ip.portal_id = p.id AND ip.removed_at IS NULL) AS participants
    {_MANAGED_PORTAL} ORDER BY p.created_at DESC, p.id""")


PORTAL_PROJECTS_SELECT_INTAKE_PORTAL_PROJECTS = text("""SELECT pp.portal_id, p.id, p.name FROM intake_portal_projects pp
    JOIN projects p ON p.id = pp.project_id WHERE pp.portal_id = ANY(CAST(:portal_ids AS text[])) ORDER BY p.name, p.id""")


# Teams the caller may open a portal for, with their projects.
# VI: Các team mà người gọi được mở cổng, kèm project của team.
MANAGEABLE_TEAMS_SELECT_TEAMS = text("""SELECT t.id, t.name, p.id AS project_id, p.name AS project_name FROM teams t
    JOIN workspace_members wm ON wm.workspace_id = t.workspace_id AND wm.user_id = :user_id AND wm.status = 'ACTIVE'
    LEFT JOIN team_members tm ON tm.team_id = t.id AND tm.user_id = wm.user_id
    LEFT JOIN projects p ON p.team_id = t.id AND p.workspace_id = t.workspace_id AND p.archived_at IS NULL
    WHERE t.workspace_id = :workspace_id AND t.archived_at IS NULL AND wm.role <> 'ADMIN_VIEWER'
    AND (wm.role IN ('OWNER','ADMIN') OR tm.role = 'LEAD') ORDER BY t.name, t.id, p.name, p.id""")


TEAM_PROJECTS_SELECT_PROJECTS = text("""SELECT id FROM projects WHERE workspace_id = :workspace_id AND team_id = :team_id
    AND archived_at IS NULL AND id = ANY(CAST(:project_ids AS text[]))""")


PARTICIPANTS_SELECT_INTAKE_PARTICIPANTS = text("""SELECT u.id, u.name, u.email, ip.joined_at, ip.removed_at,
    (SELECT count(*) FROM intake_submissions s WHERE s.portal_id = ip.portal_id AND s.submitter_id = ip.user_id) AS submissions
    FROM intake_participants ip JOIN users u ON u.id = ip.user_id WHERE ip.portal_id = :portal_id ORDER BY u.name, u.id""")


LIST_SUBMISSIONS_SELECT_INTAKE_SUBMISSIONS = text(f"""SELECT s.id, s.number, s.department, s.state, s.created_at, s.updated_at, left(s.content, 2000) AS content,
    p.id AS portal_id, p.name AS portal_name, u.id AS submitter_id, u.name AS submitter_name, u.email AS submitter_email, count(*) OVER() AS total
    FROM intake_submissions s JOIN users u ON u.id = s.submitter_id
    JOIN (SELECT p.id, p.name {_MANAGED_PORTAL}) p ON p.id = s.portal_id
    WHERE (CAST(:portal_id AS text) IS NULL OR s.portal_id = :portal_id) AND (CAST(:state AS text) IS NULL OR s.state = :state)
    ORDER BY s.created_at DESC, s.id LIMIT :limit OFFSET :offset""")


SUBMISSION_SELECT_INTAKE_SUBMISSIONS = text(f"""SELECT s.*, p.name AS portal_name, u.name AS submitter_name, u.email AS submitter_email
    FROM intake_submissions s JOIN users u ON u.id = s.submitter_id
    JOIN (SELECT p.id, p.name {_MANAGED_PORTAL}) p ON p.id = s.portal_id WHERE s.id = :submission_id""")
