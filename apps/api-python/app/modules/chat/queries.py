"""Read SQL statements of this package, kept in one place for schema review.

VI: Các câu SQL đọc của package này, gom một chỗ để rà khi schema đổi.
"""

from sqlalchemy import TextClause, text

# The rule every issue list uses: an issue without a team is open to its workspace, any other needs
# membership of its team. A conversation may carry issues of another workspace, so being active in the
# workspace of the issue is checked here too. Needs aliases `i` (issues) and `t` (its team, LEFT JOIN), and `:user`.
# VI: Đúng quy tắc của mọi danh sách issue: issue không thuộc team thì cả workspace của nó xem được, còn lại
# VI: phải là thành viên team. Cuộc trò chuyện có thể mang issue của workspace khác, nên ở đây còn kiểm tra
# VI: người xem đang hoạt động trong workspace của issue. Cần alias `i` (issues), `t` (team của nó, LEFT JOIN) và `:user`.
READABLE_ISSUE = """(i.archived_at IS NULL AND t.archived_at IS NULL
    AND EXISTS(SELECT 1 FROM workspace_members iwm WHERE iwm.workspace_id=i.workspace_id AND iwm.user_id=:user AND iwm.status='ACTIVE')
    AND (i.team_id IS NULL
    OR EXISTS(SELECT 1 FROM team_members tm WHERE tm.team_id=i.team_id AND tm.user_id=:user)))"""


LOCK_SELECT_CHAT_CONVERSATIONS = text("SELECT id FROM chat_conversations WHERE id=:id FOR UPDATE")


# The only statement that decides whether someone may read a conversation: a member of it who is still
# an active member of the workspace. Workspace roles are not consulted, so administrators get nothing.
# VI: Câu lệnh duy nhất quyết định ai được đọc một cuộc trò chuyện: người tham gia và vẫn là thành viên
# VI: đang hoạt động của workspace. Không xét vai trò workspace, nên admin không có quyền riêng nào.
ACCESS_SELECT_CHAT_CONVERSATIONS = text("""SELECT c.*, m.muted, m.last_read_seq FROM chat_conversations c
    JOIN chat_members m ON m.conversation_id=c.id AND m.user_id=:user
    JOIN workspace_members wm ON wm.workspace_id=c.workspace_id AND wm.user_id=m.user_id AND wm.status='ACTIVE'
    WHERE c.id=:id""")


# The direct chat two people share, whichever workspace it was opened in, as long as both can still read
# it. Older data may hold several: the one written in last wins, the same for both people.
# VI: Chat riêng của hai người, dù được mở ở workspace nào, miễn cả hai còn đọc được. Dữ liệu cũ có thể có
# VI: nhiều cuộc: lấy cuộc có tin gần nhất, giống nhau với cả hai người.
DIRECT_SELECT_CHAT_CONVERSATIONS = text("""SELECT c.id FROM chat_conversations c WHERE c.direct_key=:direct_key
    AND (SELECT count(*) FROM workspace_members wm JOIN users u ON u.id=wm.user_id AND u.status='ACTIVE'
        WHERE wm.workspace_id=c.workspace_id AND wm.status='ACTIVE' AND wm.user_id=ANY(CAST(:users AS text[])))=2
    ORDER BY (c.last_seq>0) DESC, c.last_message_at DESC, c.id LIMIT 1""")


MESSAGE_SELECT_CHAT_MESSAGES = text("SELECT * FROM chat_messages WHERE id=:id")


# Until its first message a direct chat exists only for whoever opened it.
# VI: Trước tin đầu tiên, chat riêng chỉ tồn tại với người đã mở nó.
AUDIENCE_SELECT_CHAT_MEMBERS = text("""SELECT m.user_id, m.muted FROM chat_members m
    JOIN chat_conversations c ON c.id=m.conversation_id
    JOIN workspace_members wm ON wm.workspace_id=c.workspace_id AND wm.user_id=m.user_id AND wm.status='ACTIVE'
    JOIN users u ON u.id=m.user_id AND u.status='ACTIVE'
    WHERE m.conversation_id=:id AND (c.kind='group' OR c.last_seq>0 OR c.created_by=m.user_id)""")


ACTIVE_SELECT_WORKSPACE_MEMBERS = text("""SELECT wm.user_id FROM workspace_members wm JOIN users u ON u.id=wm.user_id AND u.status='ACTIVE'
    WHERE wm.workspace_id=:workspace AND wm.status='ACTIVE' AND wm.user_id=ANY(CAST(:users AS text[]))""")


# Ordered by time of joining: the first active one owns the group.
# VI: Xếp theo lúc vào nhóm: người đang hoạt động đầu tiên là chủ nhóm.
MEMBERS_SELECT_CHAT_MEMBERS = text("""SELECT m.*, u.name, u.avatar_url, u.last_seen_at,
        (u.status='ACTIVE' AND wm.user_id IS NOT NULL) AS active
    FROM chat_members m JOIN chat_conversations c ON c.id=m.conversation_id JOIN users u ON u.id=m.user_id
    LEFT JOIN workspace_members wm ON wm.workspace_id=c.workspace_id AND wm.user_id=m.user_id AND wm.status='ACTIVE'
    WHERE m.conversation_id=ANY(CAST(:ids AS text[])) ORDER BY m.joined_at, m.user_id""")


LISTED = "AND (c.kind='group' OR c.last_seq>0 OR c.created_by=:user)"
SHARED = "AND c.kind='group' AND EXISTS(SELECT 1 FROM chat_members other WHERE other.conversation_id=c.id AND other.user_id=:other)"
ONE = "AND c.id=:id"
MATCHING = LISTED + """ AND (translate(lower(COALESCE(c.name,'')),:accents,:normalized) ILIKE :pattern ESCAPE '\\'
    OR EXISTS(SELECT 1 FROM chat_members other JOIN users person ON person.id=other.user_id
        WHERE other.conversation_id=c.id AND other.user_id<>:user
        AND translate(lower(person.name),:accents,:normalized) ILIKE :pattern ESCAPE '\\'))"""


def conversations_select_chat_conversations_sql(clause: str) -> TextClause:
    # Sending a message marks everything up to it as read, so one's own messages never count.
    # Counting stops at 100 so a long absence does not make the list slow; apps show "99+".
    # VI: Gửi tin là đánh dấu đã đọc tới tin đó, nên tin của chính mình không bao giờ bị đếm.
    # VI: Đếm dừng ở 100 để vắng lâu không làm danh sách chậm; app hiện "99+".
    return text(f"""SELECT c.*, w.slug AS workspace_slug, creator.name AS creator_name, m.muted, m.last_read_seq,
            last.id AS last_id, last.content AS last_content, last.author_id AS last_author_id, author.name AS last_author_name,
            last.deleted_at AS last_deleted_at, last.created_at AS last_created_at,
            (SELECT a.filename FROM attachments a WHERE a.workspace_id=c.workspace_id AND a.entity_type='chat-message'
                AND a.entity_id=last.id ORDER BY a.created_at, a.id LIMIT 1) AS last_filename,
            (SELECT count(*) FROM (SELECT 1 FROM chat_messages x WHERE x.conversation_id=c.id AND x.seq>m.last_read_seq
                AND x.deleted_at IS NULL LIMIT 100) capped) AS unread,
            EXISTS(SELECT 1 FROM chat_messages x WHERE x.conversation_id=c.id AND x.seq>m.last_read_seq
                AND x.deleted_at IS NULL AND x.mention_ids @> to_jsonb(CAST(:user AS text))) AS mentioned
        FROM chat_members m JOIN chat_conversations c ON c.id=m.conversation_id
        JOIN workspace_members wm ON wm.workspace_id=c.workspace_id AND wm.user_id=m.user_id AND wm.status='ACTIVE'
        JOIN workspaces w ON w.id=c.workspace_id
        JOIN users creator ON creator.id=c.created_by
        LEFT JOIN chat_messages last ON last.conversation_id=c.id AND last.seq=c.last_seq
        LEFT JOIN users author ON author.id=last.author_id
        WHERE m.user_id=:user {clause}
        ORDER BY c.last_message_at DESC, c.id""")


# A muted conversation counts only the messages that name the person.
# VI: Cuộc trò chuyện đã tắt thông báo chỉ tính các tin nhắc đích danh người đó.
UNREAD_SELECT_CHAT_MESSAGES = text("""SELECT count(*) AS messages, count(DISTINCT x.conversation_id) AS conversations
    FROM chat_members m JOIN chat_conversations c ON c.id=m.conversation_id
    JOIN workspace_members wm ON wm.workspace_id=c.workspace_id AND wm.user_id=m.user_id AND wm.status='ACTIVE'
    JOIN chat_messages x ON x.conversation_id=c.id AND x.seq>m.last_read_seq AND x.deleted_at IS NULL
    WHERE m.user_id=:user
    AND (NOT m.muted OR x.mention_ids @> to_jsonb(CAST(:user AS text)))""")


MESSAGE_COLUMNS = """x.*, u.name AS author_name, u.avatar_url AS author_avatar_url,
    r.seq AS reply_seq, r.content AS reply_content, r.deleted_at AS reply_deleted_at, r.author_id AS reply_author_id, ru.name AS reply_author_name,
    (SELECT a.filename FROM attachments a WHERE a.workspace_id=c.workspace_id AND a.entity_type='chat-message' AND a.entity_id=r.id
        ORDER BY a.created_at, a.id LIMIT 1) AS reply_filename"""
MESSAGE_JOINS = """JOIN chat_conversations c ON c.id=x.conversation_id JOIN users u ON u.id=x.author_id
    LEFT JOIN chat_messages r ON r.id=x.reply_to_id LEFT JOIN users ru ON ru.id=r.author_id"""


def page_select_chat_messages_sql(*, newest_first: bool) -> TextClause:
    return text(f"""SELECT {MESSAGE_COLUMNS} FROM chat_messages x {MESSAGE_JOINS}
        WHERE x.conversation_id=:conversation AND x.seq>:after AND x.seq<:before
        ORDER BY x.seq {'DESC' if newest_first else 'ASC'} LIMIT :limit""")


ONE_SELECT_CHAT_MESSAGES = text(f"SELECT {MESSAGE_COLUMNS} FROM chat_messages x {MESSAGE_JOINS} WHERE x.id=:id")


# shortcut: scans every message of the person's own conversations, add a trigram index when it gets slow.
# VI: shortcut: quét mọi tin trong các cuộc trò chuyện của chính người đó, thêm index trigram khi thấy chậm.
SEARCH_SELECT_CHAT_MESSAGES = text(f"""SELECT {MESSAGE_COLUMNS}, c.kind AS conversation_kind, c.name AS conversation_name
    FROM chat_members m JOIN chat_messages x ON x.conversation_id=m.conversation_id {MESSAGE_JOINS}
    JOIN workspace_members wm ON wm.workspace_id=c.workspace_id AND wm.user_id=m.user_id AND wm.status='ACTIVE'
    WHERE m.user_id=:user AND x.deleted_at IS NULL
    AND (CAST(:conversation AS text) IS NULL OR c.id=CAST(:conversation AS text))
    AND translate(lower(x.content),:accents,:normalized) ILIKE :pattern ESCAPE '\\'
    ORDER BY x.created_at DESC, x.id DESC LIMIT :limit""")


BY_CLIENT_KEY_SELECT_CHAT_MESSAGES = text(
    "SELECT id FROM chat_messages WHERE conversation_id=:conversation AND author_id=:user AND client_key=:key"
)


REACTIONS_SELECT_CHAT_REACTIONS = text("""SELECT message_id, emoji, array_agg(user_id ORDER BY created_at, user_id) AS user_ids
    FROM chat_reactions WHERE message_id=ANY(CAST(:ids AS text[])) GROUP BY message_id, emoji ORDER BY MIN(created_at), emoji""")


MESSAGE_FILES_SELECT_ATTACHMENTS = text("""SELECT a.id, a.entity_id, a.filename, a.mime_type, a.size
    FROM chat_messages x JOIN chat_conversations c ON c.id=x.conversation_id
    JOIN attachments a ON a.workspace_id=c.workspace_id AND a.entity_type='chat-message' AND a.entity_id=x.id
    WHERE x.id=ANY(CAST(:ids AS text[])) ORDER BY a.created_at, a.id""")


FILES_SELECT_ATTACHMENTS = text("""SELECT a.id, a.filename, a.mime_type, a.size, a.created_at, x.id AS message_id, x.seq, u.id AS user_id, u.name AS user_name
    FROM chat_messages x JOIN attachments a ON a.workspace_id=:workspace AND a.entity_type='chat-message' AND a.entity_id=x.id
    JOIN users u ON u.id=a.uploaded_by
    WHERE x.conversation_id=:conversation AND x.deleted_at IS NULL
    AND (CAST(:before AS text) IS NULL OR (a.created_at, a.id)<(SELECT b.created_at, b.id FROM attachments b WHERE b.id=CAST(:before AS text)))
    ORDER BY a.created_at DESC, a.id DESC LIMIT :limit""")


ISSUE_COLUMNS = f"""i.id, w.slug AS workspace_slug, i.identifier, i.title, i.due_date, s.name AS status_name, s.category AS status_category, s.color AS status_color,
    a.id AS assignee_id, a.name AS assignee_name, a.avatar_url AS assignee_avatar_url, {READABLE_ISSUE} AS readable"""
ISSUE_JOINS = """JOIN issues i ON i.id=link.issue_id JOIN workspaces w ON w.id=i.workspace_id JOIN issue_statuses s ON s.id=i.status_id
    LEFT JOIN teams t ON t.id=i.team_id LEFT JOIN users a ON a.id=i.assignee_id"""


MESSAGE_ISSUES_SELECT_CHAT_MESSAGE_ISSUES = text(f"""SELECT link.message_id, {ISSUE_COLUMNS} FROM chat_message_issues link {ISSUE_JOINS}
    WHERE link.message_id=ANY(CAST(:ids AS text[])) ORDER BY link.created_at, i.identifier""")


CONVERSATION_ISSUES_SELECT_CHAT_MESSAGE_ISSUES = text(f"""SELECT link.message_id, {ISSUE_COLUMNS}
    FROM (SELECT DISTINCT ON (l.issue_id) l.issue_id, l.message_id, x.seq FROM chat_message_issues l
        JOIN chat_messages x ON x.id=l.message_id WHERE x.conversation_id=:conversation ORDER BY l.issue_id, x.seq DESC) link {ISSUE_JOINS}
    ORDER BY link.seq DESC, i.identifier LIMIT 100""")
