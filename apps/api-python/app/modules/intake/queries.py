"""Read SQL statements of this package, kept in one place for schema review.

VI: Các câu SQL đọc của package này, gom một chỗ để rà khi schema đổi.
"""

from sqlalchemy import TextClause, text

from ..mcp.policy import AccessPolicy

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


# A portal without its description, which may be as long as a book and is read on one page only.
# VI: Một cổng không kèm mô tả, vì mô tả có thể dài như một cuốn sách và chỉ một trang đọc tới.
_HAS_INTRO = """(p.intro IS NOT NULL OR EXISTS(SELECT 1 FROM attachments a WHERE a.entity_type = 'intake-portal' AND a.entity_id = p.id)) AS has_intro"""
_PORTAL = f"p.id, p.workspace_id, p.team_id, p.name, p.default_department, p.status, p.share_token, p.archived_at, p.created_at, {_HAS_INTRO}"


OPEN_PORTAL_SELECT_INTAKE_PORTALS = text(f"SELECT {_PORTAL} FROM intake_portals p WHERE p.id = :portal_id AND {_OPEN_TO_USER}")


INTRO_SELECT_INTAKE_PORTALS = text("SELECT intro, intro_format FROM intake_portals WHERE id = :portal_id")


INTRO_FILES_SELECT_ATTACHMENTS = text("""SELECT id, filename, mime_type, size FROM attachments
    WHERE entity_type = 'intake-portal' AND entity_id = :portal_id ORDER BY created_at, id""")


LIST_PORTALS_SELECT_INTAKE_PORTALS = text(
    f"SELECT p.id, p.name, p.status FROM intake_portals p WHERE {_OPEN_TO_USER} ORDER BY p.created_at DESC, p.id"
)


LAST_DEPARTMENT_SELECT_INTAKE_SUBMISSIONS = text(
    "SELECT department FROM intake_submissions WHERE submitter_id = :user_id ORDER BY created_at DESC, id LIMIT 1"
)


LIST_PENDING_SELECT_INTAKE_SUBMISSIONS = text("""SELECT s.number, s.department, s.state, s.created_at, (s.submitter_id = :user_id OR s.on_behalf_id = :user_id) IS TRUE AS mine
    FROM intake_submissions s WHERE s.portal_id = :portal_id AND s.state IN ('new','reviewing','waiting')
    AND (CAST(:before AS integer) IS NULL OR s.number < :before) ORDER BY s.number DESC LIMIT :limit""")


BY_CLIENT_KEY_SELECT_INTAKE_SUBMISSIONS = text(
    "SELECT id, portal_id, number FROM intake_submissions WHERE submitter_id = :user_id AND client_key = :client_key"
)


LIST_MINE_SELECT_INTAKE_SUBMISSIONS = text("""SELECT s.id, s.number, s.state, s.created_at, s.updated_at, left(s.content, 2000) AS content
    FROM intake_submissions s WHERE s.portal_id = :portal_id AND (s.submitter_id = :user_id OR s.on_behalf_id = :user_id) ORDER BY s.number DESC""")


MINE_SELECT_INTAKE_SUBMISSIONS = text("""SELECT s.*, u.name AS submitter_name, b.name AS on_behalf_name FROM intake_submissions s
    JOIN users u ON u.id = s.submitter_id LEFT JOIN users b ON b.id = s.on_behalf_id
    WHERE s.portal_id = :portal_id AND s.number = :number AND (s.submitter_id = :user_id OR s.on_behalf_id = :user_id)""")


LOCK_MINE_SELECT_INTAKE_SUBMISSIONS = text(
    "SELECT * FROM intake_submissions WHERE portal_id = :portal_id AND number = :number AND (submitter_id = :user_id OR on_behalf_id = :user_id) FOR UPDATE"
)


HAS_WORK_SELECT_INTAKE_RESULTS = text(
    "SELECT 1 FROM intake_results WHERE submission_id = :submission_id AND item_id IS NOT NULL LIMIT 1"
)


# What someone wrote comes before the change of state it caused, which carries the same time.
# VI: Điều người dùng viết đứng trước thay đổi trạng thái do nó gây ra, vốn có cùng mốc giờ.
MESSAGES_SELECT_INTAKE_MESSAGES = text("""SELECT m.id, m.kind, m.content, m.data, m.created_at, m.author_id, m.via_mcp, u.name AS author_name
    FROM intake_messages m LEFT JOIN users u ON u.id = m.author_id WHERE m.submission_id = :submission_id ORDER BY m.created_at, m.kind = 'event', m.id""")


# A file a later version of the request left out opens from its history only.
# VI: Tệp mà bản sau của yêu cầu đã bỏ ra thì chỉ mở được từ lịch sử.
_CURRENT = """COALESCE((SELECT max(v.number) FILTER (WHERE a.id = ANY(v.file_ids)) = max(v.number)
    FROM intake_revisions v WHERE v.submission_id = a.entity_id), TRUE)"""


FILES_SELECT_ATTACHMENTS = text(f"""SELECT a.id, a.filename, a.mime_type, a.size FROM attachments a
    WHERE a.entity_type = 'intake-submission' AND a.entity_id = :submission_id AND {_CURRENT} ORDER BY a.created_at, a.id""")


ALL_FILES_SELECT_ATTACHMENTS = text("""SELECT id, filename, mime_type, size FROM attachments
    WHERE entity_type = 'intake-submission' AND entity_id = :submission_id""")


# Files of the request itself, without those sent with a message.
# VI: Tệp của chính yêu cầu, không gồm tệp gửi kèm tin nhắn.
OWN_FILES_SELECT_ATTACHMENTS = text(f"""SELECT a.id FROM attachments a WHERE a.entity_type = 'intake-submission' AND a.entity_id = :submission_id AND {_CURRENT}
    AND NOT EXISTS (SELECT 1 FROM intake_messages m WHERE m.submission_id = a.entity_id AND jsonb_exists(m.data->'files', a.id)) ORDER BY a.created_at, a.id""")


REVISION_NUMBER_SELECT_INTAKE_REVISIONS = text("SELECT COALESCE(max(number), 1) FROM intake_revisions WHERE submission_id = :submission_id")


REVISIONS_SELECT_INTAKE_REVISIONS = text("""SELECT v.number, v.author_id, u.name AS author_name, v.by_team, v.department, v.content, v.file_ids, v.created_at
    FROM intake_revisions v JOIN users u ON u.id = v.author_id WHERE v.submission_id = :submission_id ORDER BY v.number DESC""")


RECENT_EDIT_SELECT_INTAKE_REVISIONS = text("""SELECT 1 FROM intake_revisions
    WHERE submission_id = :submission_id AND number > 1 AND NOT by_team AND created_at > :since LIMIT 1""")


_EDITS = """(SELECT COALESCE(max(v.number), 1) FROM intake_revisions v WHERE v.submission_id = s.id) AS revision,
    (SELECT max(v.created_at) FROM intake_revisions v WHERE v.submission_id = s.id) AS edited_at"""


_TEAM_READS = """p.archived_at IS NULL AND EXISTS(SELECT 1 FROM workspace_members wm LEFT JOIN team_members tm ON tm.user_id = wm.user_id AND tm.team_id = p.team_id
            WHERE wm.workspace_id = p.workspace_id AND wm.user_id = :user_id AND wm.status = 'ACTIVE'
            AND (tm.user_id IS NOT NULL OR wm.role IN ('OWNER','ADMIN','ADMIN_VIEWER')))"""


# A file of a submission opens for its submitter and the person it was sent for while the portal is open to them, and for the
# receiving team and workspace administrators whatever the portal's state.
# VI: Tệp của bài gửi mở được cho người gửi và người được gửi hộ khi cổng còn mở với họ, và cho team tiếp nhận cùng quản
# VI: trị workspace dù cổng ở trạng thái nào.
FILE_ACCESS_SELECT_INTAKE_SUBMISSIONS = text(f"""SELECT 1 FROM intake_submissions s JOIN intake_portals p ON p.id = s.portal_id
    WHERE s.id = :submission_id AND (((s.submitter_id = :user_id OR s.on_behalf_id = :user_id) AND {_OPEN_TO_USER})
        OR ({_TEAM_READS}))""")


# A file of a portal's description opens for whoever opens the portal, and for its team also while
# the portal is closed.
# VI: Tệp trong mô tả cổng mở được cho ai mở được cổng, và cho team của cổng cả khi cổng đã đóng.
INTRO_FILE_ACCESS_SELECT_INTAKE_PORTALS = text(f"""SELECT 1 FROM intake_portals p WHERE p.id = :portal_id AND (({_OPEN_TO_USER}) OR ({_TEAM_READS}))""")


RECENT_NOTICE_SELECT_NOTIFICATIONS = text("""SELECT 1 FROM notifications
    WHERE workspace_id = :workspace_id AND entity_type = 'intake' AND entity_id = :portal_id AND type = 'intake.submitted' AND created_at > :since LIMIT 1""")


_MANAGED_PORTAL = """FROM intake_portals p JOIN teams t ON t.id = p.team_id
    JOIN workspace_members wm ON wm.workspace_id = p.workspace_id AND wm.user_id = :user_id AND wm.status = 'ACTIVE'
    LEFT JOIN team_members tm ON tm.team_id = p.team_id AND tm.user_id = wm.user_id
    WHERE p.workspace_id = :workspace_id AND p.archived_at IS NULL
    AND (tm.user_id IS NOT NULL OR wm.role IN ('OWNER','ADMIN','ADMIN_VIEWER'))"""


MANAGED_PORTAL_SELECT_INTAKE_PORTALS = text(
    f"SELECT {_PORTAL}, t.name AS team_name, wm.role AS workspace_role, tm.role AS team_role {_MANAGED_PORTAL} AND p.id = :portal_id"
)


LIST_MANAGED_SELECT_INTAKE_PORTALS = text(f"""SELECT {_PORTAL}, t.name AS team_name, wm.role AS workspace_role, tm.role AS team_role,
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
    (SELECT count(*) FROM intake_submissions s WHERE s.portal_id = ip.portal_id AND (s.submitter_id = ip.user_id OR s.on_behalf_id = ip.user_id)) AS submissions
    FROM intake_participants ip JOIN users u ON u.id = ip.user_id WHERE ip.portal_id = :portal_id ORDER BY u.name, u.id""")


_ON_BEHALF = "s.on_behalf_id, b.name AS on_behalf_name, b.email AS on_behalf_email"


LIST_SUBMISSIONS_SELECT_INTAKE_SUBMISSIONS = text(f"""SELECT s.id, s.number, s.department, s.state, s.waiting_since, s.created_at, s.updated_at, left(s.content, 2000) AS content, {_EDITS},
    p.id AS portal_id, p.name AS portal_name, u.id AS submitter_id, u.name AS submitter_name, u.email AS submitter_email, {_ON_BEHALF}, count(*) OVER() AS total
    FROM intake_submissions s JOIN users u ON u.id = s.submitter_id LEFT JOIN users b ON b.id = s.on_behalf_id
    JOIN (SELECT p.id, p.name {_MANAGED_PORTAL}) p ON p.id = s.portal_id
    WHERE (CAST(:portal_id AS text) IS NULL OR s.portal_id = :portal_id) AND (CAST(:state AS text) IS NULL OR s.state = :state)
    ORDER BY s.created_at DESC, s.id LIMIT :limit OFFSET :offset""")


SUBMISSION_SELECT_INTAKE_SUBMISSIONS = text(f"""SELECT s.*, {_EDITS}, p.name AS portal_name, p.workspace_id, p.team_id, p.workspace_role, p.team_role,
    u.name AS submitter_name, u.email AS submitter_email, {_ON_BEHALF}
    FROM intake_submissions s JOIN users u ON u.id = s.submitter_id LEFT JOIN users b ON b.id = s.on_behalf_id
    JOIN (SELECT p.id, p.name, p.workspace_id, p.team_id, wm.role AS workspace_role, tm.role AS team_role {_MANAGED_PORTAL}) p ON p.id = s.portal_id
    WHERE s.id = :submission_id""")


# Triage of one portal runs one at a time: item numbers follow each other, and two requests naming
# the same issue end up on one item. The portal comes first, as when a request is sent.
# VI: Phân loại trong một cổng chạy lần lượt: số việc nối tiếp nhau, và hai yêu cầu cùng chỉ một issue
# VI: thì dùng chung một việc. Khoá cổng trước, giống lúc gửi bài.
LOCK_PORTAL_SELECT_INTAKE_PORTALS = text("SELECT id FROM intake_portals WHERE id = :portal_id FOR UPDATE")


LOCK_SUBMISSION_SELECT_INTAKE_SUBMISSIONS = text("SELECT state, version, submitter_id, department, content, created_at FROM intake_submissions WHERE id = :submission_id FOR UPDATE")


# An item with its issue's progress. When the issue is a duplicate of one that is public on the same
# portal, the progress and the reason are those of the work that goes on.
# VI: Một việc kèm tiến độ của issue. Khi issue bị đánh dấu trùng với issue đã công khai trên cùng cổng,
# VI: tiến độ và lý do lấy theo việc đang được làm tiếp.
_ITEMS = """SELECT it.id, it.portal_id, it.number, it.title, it.body, it.visibility, it.version, it.issue_id, it.close_note AS own_note,
    i.identifier AS issue_identifier, i.title AS issue_title, i.issue_type, i.archived_at AS issue_archived_at, dup.number AS duplicate_of,
    CASE WHEN dup.id IS NULL THEN st.category ELSE dst.category END AS category,
    CASE WHEN dup.id IS NULL THEN it.close_note ELSE dup.close_note END AS close_note,
    GREATEST(it.updated_at, i.completed_at, i.canceled_at) AS updated_at,
    (SELECT count(*) FROM intake_results r WHERE r.item_id = it.id AND NOT r.proposed) AS requests
    FROM intake_items it JOIN issues i ON i.id = it.issue_id JOIN issue_statuses st ON st.id = i.status_id
    LEFT JOIN issues di ON di.id = i.duplicate_of_id AND di.archived_at IS NULL LEFT JOIN issue_statuses dst ON dst.id = di.status_id
    LEFT JOIN intake_items dup ON dup.issue_id = di.id AND dup.portal_id = it.portal_id AND dup.visibility = 'published'"""


RESULTS_SELECT_INTAKE_RESULTS = text(f"""SELECT r.submission_id, r.position, r.part, r.outcome, r.explanation, r.proposed, r.decided_at, it.id AS item_id, it.number AS item_number,
    it.title AS item_title, it.visibility, it.issue_id, it.issue_identifier, it.issue_title, it.issue_archived_at, it.category, it.close_note, it.own_note, it.duplicate_of
    FROM intake_results r LEFT JOIN ({_ITEMS}) it ON it.id = r.item_id
    WHERE r.submission_id = ANY(CAST(:submission_ids AS text[])) ORDER BY r.submission_id, r.position""")


# shortcut: one page of 500 items, searched in the browser; page on the server when a portal has more.
# VI: shortcut: một trang 500 việc, tìm ngay trong trình duyệt; phân trang ở server khi cổng có nhiều hơn.
LIST_PUBLISHED_SELECT_INTAKE_ITEMS = text(f"""SELECT it.*, EXISTS(SELECT 1 FROM intake_results r JOIN intake_submissions s ON s.id = r.submission_id
        WHERE r.item_id = it.id AND NOT r.proposed AND (s.submitter_id = :user_id OR s.on_behalf_id = :user_id)) AS mine
    FROM ({_ITEMS}) it WHERE it.portal_id = :portal_id AND it.visibility = 'published' AND it.issue_archived_at IS NULL
    ORDER BY it.updated_at DESC, it.number DESC LIMIT 500""")


PUBLISHED_ITEM_SELECT_INTAKE_ITEMS = text(f"""SELECT it.* FROM ({_ITEMS}) it
    WHERE it.portal_id = :portal_id AND it.number = :number AND it.visibility = 'published' AND it.issue_archived_at IS NULL""")


MINE_OF_ITEM_SELECT_INTAKE_SUBMISSIONS = text("""SELECT DISTINCT s.number FROM intake_results r JOIN intake_submissions s ON s.id = r.submission_id
    WHERE r.item_id = :item_id AND NOT r.proposed AND (s.submitter_id = :user_id OR s.on_behalf_id = :user_id) ORDER BY s.number""")


ITEM_FILES_SELECT_INTAKE_ITEM_FILES = text("""SELECT f.item_id, a.id, a.filename, a.mime_type, a.size, a.object_key FROM intake_item_files f
    JOIN attachments a ON a.id = f.attachment_id WHERE f.item_id = ANY(CAST(:item_ids AS text[])) ORDER BY f.item_id, f.position""")


# Pictures the team may show on an item: those of the requests behind it, and those it shows already
# even when an edit took them out of the request.
# VI: Các ảnh team được phép đưa lên một việc: ảnh của những yêu cầu đứng sau việc đó, và ảnh việc đang
# VI: hiện dù lần sửa sau đã bỏ ảnh đó khỏi yêu cầu.
ITEM_PICTURES_SELECT_ATTACHMENTS = text(f"""SELECT a.id, a.filename, a.mime_type, a.size FROM attachments a WHERE a.entity_type = 'intake-submission'
    AND a.mime_type LIKE 'image/%' AND a.entity_id IN (SELECT r.submission_id FROM intake_results r WHERE r.item_id = :item_id)
    AND ({_CURRENT} OR a.id IN (SELECT f.attachment_id FROM intake_item_files f WHERE f.item_id = :item_id)) ORDER BY a.created_at, a.id""")


LIST_MANAGED_ITEMS_SELECT_INTAKE_ITEMS = text(f"""SELECT it.*, p.name AS portal_name, p.workspace_role, p.team_role, count(*) OVER() AS total
    FROM ({_ITEMS}) it JOIN (SELECT p.id, p.name, wm.role AS workspace_role, tm.role AS team_role {_MANAGED_PORTAL}) p ON p.id = it.portal_id
    WHERE (CAST(:portal_id AS text) IS NULL OR it.portal_id = :portal_id) AND (CAST(:visibility AS text) IS NULL OR it.visibility = :visibility)
    ORDER BY it.updated_at DESC, it.id LIMIT :limit OFFSET :offset""")


MANAGED_ITEMS_SELECT_INTAKE_ITEMS = text(f"""SELECT it.*, p.name AS portal_name, p.workspace_role, p.team_role
    FROM ({_ITEMS}) it JOIN (SELECT p.id, p.name, wm.role AS workspace_role, tm.role AS team_role {_MANAGED_PORTAL}) p ON p.id = it.portal_id
    WHERE it.id = ANY(CAST(:item_ids AS text[]))""")


LOCK_ITEM_SELECT_INTAKE_ITEMS = text("SELECT version FROM intake_items WHERE id = :item_id FOR UPDATE")


ITEM_OF_ISSUE_SELECT_INTAKE_ITEMS = text("SELECT id, portal_id, number FROM intake_items WHERE issue_id = :issue_id")


STORED_FILES_SELECT_ATTACHMENTS = text(f"""SELECT a.id, a.filename, a.mime_type, a.size, a.object_key FROM attachments a
    WHERE a.entity_type = 'intake-submission' AND a.entity_id = :submission_id AND {_CURRENT} ORDER BY a.created_at, a.id""")


IS_MEMBER_SELECT_WORKSPACE_MEMBERS = text("SELECT 1 FROM workspace_members WHERE workspace_id = :workspace_id AND user_id = :user_id AND status = 'ACTIVE'")


PARTICIPANT_SELECT_INTAKE_PARTICIPANTS = text(
    "SELECT email_enabled FROM intake_participants WHERE portal_id = :portal_id AND user_id = :user_id AND removed_at IS NULL"
)


ITEM_REQUESTS_SELECT_INTAKE_SUBMISSIONS = text("""SELECT DISTINCT s.id, s.number FROM intake_results r JOIN intake_submissions s ON s.id = r.submission_id
    WHERE r.item_id = :item_id AND NOT r.proposed ORDER BY s.number""")


ITEM_OF_READ_ISSUE_SELECT_INTAKE_ITEMS = text(f"SELECT it.id FROM intake_items it WHERE it.issue_id = :issue_id AND it.portal_id IN (SELECT p.id {_MANAGED_PORTAL})")


# The way from a public item to its issue, for members of the receiving team only.
# VI: Đường từ việc công khai tới issue, chỉ cho thành viên team tiếp nhận.
ISSUE_OF_ITEM_SELECT_ISSUES = text("""SELECT w.slug, i.identifier FROM intake_items it JOIN intake_portals p ON p.id = it.portal_id AND p.archived_at IS NULL
    JOIN workspaces w ON w.id = p.workspace_id JOIN issues i ON i.id = it.issue_id
    JOIN workspace_members wm ON wm.workspace_id = p.workspace_id AND wm.user_id = :user_id AND wm.status = 'ACTIVE'
    JOIN team_members tm ON tm.team_id = p.team_id AND tm.user_id = :user_id
    WHERE p.id = :portal_id AND it.number = :number""")


# Requests the team has answered, of people who joined by link and can still open the portal; one sent
# for somebody else comes once for each of the two.
# shortcut: every pass reads all of them; keep a "finished" mark once a workspace has tens of thousands.
# VI: Các yêu cầu team đã trả lời, của người vào bằng link và còn mở được cổng; bài gửi hộ xuất hiện
# VI: một lần cho mỗi người trong hai người.
# VI: shortcut: mỗi lượt đọc tất cả; thêm dấu "đã kết thúc" khi workspace có hàng chục nghìn yêu cầu.
ANSWERED_SELECT_INTAKE_SUBMISSIONS = text("""SELECT s.id, s.state, s.waiting_since, s.notified_status, s.updated_at, ip.user_id, p.workspace_id, ip.email_enabled
    FROM intake_submissions s JOIN intake_portals p ON p.id = s.portal_id AND p.archived_at IS NULL AND p.status <> 'closed'
    JOIN intake_participants ip ON ip.portal_id = p.id AND ip.user_id IN (s.submitter_id, s.on_behalf_id) AND ip.removed_at IS NULL
    WHERE s.state IN ('waiting', 'resolved')""")


UNEXPLAINED_SELECT_INTAKE_ITEMS = text(f"""SELECT it.id AS item_id, it.number, it.title, it.issue_identifier AS identifier, p.id AS portal_id, p.workspace_id, p.team_id, s.id AS submission_id
    FROM ({_ITEMS}) it JOIN issues i ON i.id = it.issue_id JOIN intake_portals p ON p.id = it.portal_id AND p.archived_at IS NULL
    JOIN intake_results r ON r.item_id = it.id AND NOT r.proposed JOIN intake_submissions s ON s.id = r.submission_id AND s.state <> 'withdrawn'
    WHERE it.category = 'CANCELED' AND it.duplicate_of IS NULL AND it.issue_archived_at IS NULL AND COALESCE(btrim(it.own_note), '') = ''
    AND NOT EXISTS (SELECT 1 FROM intake_messages m WHERE m.submission_id = s.id AND m.data->>'event' = 'needs_reason'
        AND m.created_at >= COALESCE(i.canceled_at, m.created_at)) ORDER BY it.id, s.id""")


# The portal's MCP tools. Every statement repeats the connection's own limits.
# VI: Các công cụ MCP của cổng. Câu lệnh nào cũng lặp lại giới hạn của chính kết nối.
_OUTSIDE = "EXISTS (SELECT 1 FROM intake_portal_projects pp WHERE pp.portal_id = p.id AND NOT pp.project_id = ANY(CAST(:projects AS text[])))"


def _team_portals(policy: AccessPolicy) -> str:
    return f"p.workspace_id = :workspace AND p.archived_at IS NULL AND {policy.team_clause('p.team_id')}"


def _portals(policy: AccessPolicy) -> str:
    return f"{_team_portals(policy)} AND (:all_projects OR NOT {_OUTSIDE})"


def out_of_reach_sql(policy: AccessPolicy) -> TextClause:
    return text(f"SELECT count(*) FROM intake_portals p WHERE {_team_portals(policy)} AND NOT :all_projects AND {_OUTSIDE}")


def agent_portal_sql(policy: AccessPolicy) -> TextClause:
    return text(f"SELECT p.id, p.team_id FROM intake_portals p WHERE {_portals(policy)} AND (CAST(:portal_id AS text) IS NULL OR p.id = :portal_id) LIMIT 1")


def agent_projects_sql(policy: AccessPolicy) -> TextClause:
    return text(f"""SELECT p.id, p.name, p.description FROM projects p JOIN intake_portal_projects ip ON ip.project_id = p.id
        WHERE ip.portal_id = :portal_id AND {policy.project_read_clause()} ORDER BY p.name, p.id""")


def find_submission_sql(policy: AccessPolicy) -> TextClause:
    return text(f"""SELECT s.id FROM intake_submissions s JOIN intake_portals p ON p.id = s.portal_id
        WHERE {_portals(policy)} AND (s.id = :reference OR 'YC-' || s.number = upper(:reference))
        AND (CAST(:portal_id AS text) IS NULL OR p.id = :portal_id) LIMIT 2""")


def queue_sql(policy: AccessPolicy) -> TextClause:
    return text(f"""SELECT s.id, s.number, s.department, left(s.content, 2000) AS content, s.created_at, s.waiting_since, s.reopened_at,
        p.id AS portal_id, p.name AS portal_name, count(*) OVER() AS total,
        (SELECT count(*) FROM attachments a WHERE a.entity_type = 'intake-submission' AND a.entity_id = s.id AND a.mime_type LIKE 'image/%' AND {_CURRENT}) AS images
        FROM intake_submissions s JOIN intake_portals p ON p.id = s.portal_id
        WHERE {_portals(policy)} AND (CAST(:portal_id AS text) IS NULL OR p.id = :portal_id)
        AND CASE :needs WHEN 'overdue_reply' THEN s.state = 'waiting' AND s.waiting_since < CAST(:overdue AS timestamp)
            WHEN 'reopened' THEN s.state = 'new' AND s.reopened_at IS NOT NULL ELSE s.state = 'new' END
        ORDER BY s.created_at, s.id LIMIT :limit""")


def readable_issues_sql(policy: AccessPolicy) -> TextClause:
    return text(f"SELECT i.id FROM issues i WHERE i.id = ANY(CAST(:ids AS text[])) AND {policy.issue_clause()}")


# shortcut: reads every issue of one team; add a search index when a team passes some 20,000 issues.
# VI: shortcut: đọc mọi issue của một team; thêm chỉ mục tìm kiếm khi team vượt khoảng 20.000 issue.
def related_issues_sql(policy: AccessPolicy) -> TextClause:
    def plain(value: str) -> str:
        return f"' ' || regexp_replace(translate(lower({value}), :accents, :normalized), '[^a-z0-9]+', ' ', 'g') || ' '"

    # A description that holds a secret is not searched, so a hit cannot confirm the hidden text.
    # VI: Mô tả có bí mật thì không được tìm, nên kết quả khớp không thể tiết lộ phần chữ bị ẩn.
    return text(f"""WITH known AS MATERIALIZED (
            SELECT i.id, i.identifier, i.title, i.description, i.completed_at, i.updated_at, st.name AS status, st.category,
                it.id AS item_id, it.number AS item_number, it.title AS item_title, it.visibility,
                {plain("i.title || ' ' || COALESCE(it.title, '')")} AS heading,
                {plain("CASE WHEN i.description LIKE '%flowie-secret%' THEN '' ELSE COALESCE(i.description, '') END || ' ' || COALESCE(it.body, '')")} AS body
            FROM issues i JOIN issue_statuses st ON st.id = i.status_id LEFT JOIN intake_items it ON it.issue_id = i.id AND it.portal_id = :portal_id
            WHERE i.team_id = :team_id AND {policy.issue_clause()})
        SELECT known.*, best.score FROM known CROSS JOIN LATERAL (
            SELECT max(hit.score) AS score FROM (
                SELECT avg(CASE WHEN known.heading LIKE '% ' || w.word || ' %' THEN 3.0 WHEN known.body LIKE '% ' || w.word || ' %' THEN 1.0 ELSE 0.0 END) AS score
                FROM unnest(CAST(:words AS text[]), CAST(:phrases AS integer[])) AS w(word, phrase) GROUP BY w.phrase) hit) best
        WHERE best.score >= 0.75 ORDER BY best.score DESC, known.updated_at DESC, known.id LIMIT :limit""")


def issue_requests_sql(policy: AccessPolicy) -> TextClause:
    return text(f"""SELECT it.id AS item_id, it.number AS item_number, it.visibility, p.id AS portal_id, s.id AS submission_id, s.number
        FROM intake_items it JOIN intake_portals p ON p.id = it.portal_id
        LEFT JOIN intake_results r ON r.item_id = it.id LEFT JOIN intake_submissions s ON s.id = r.submission_id
        WHERE it.issue_id = :issue AND {_portals(policy)} ORDER BY s.number LIMIT 50""")


BY_EMAIL_SELECT_USERS = text("SELECT id, status FROM users WHERE lower(email) = :email ORDER BY id LIMIT 1")


REMOVED_ACCOUNTS_SELECT_USER_IDENTITIES = text("""SELECT i.provider_account_id FROM intake_participants ip JOIN user_identities i ON i.user_id = ip.user_id AND i.provider = 'MICROSOFT'
    WHERE ip.portal_id = :portal_id AND ip.removed_at IS NOT NULL AND i.provider_account_id = ANY(CAST(:accounts AS text[]))""")
