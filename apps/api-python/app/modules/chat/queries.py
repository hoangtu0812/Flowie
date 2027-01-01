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


# A direct chat belongs to every workspace the two opened it in: its own, and one row per other workspace
# that names it in `merged_into_id` and holds nothing else. An id of such a row still leads to the chat,
# because links, Inbox rows and open tabs keep the id they were made with.
# VI: Chat riêng thuộc mọi workspace mà hai người từng mở nó: workspace của chính nó, và mỗi workspace khác một
# VI: dòng trỏ tới nó bằng `merged_into_id`, không chứa gì khác. Id của dòng đó vẫn dẫn tới cuộc trò chuyện,
# VI: vì link, dòng Inbox và tab đang mở giữ id lúc chúng được tạo.
REAL_ID = "(SELECT COALESCE(named.merged_into_id, named.id) FROM chat_conversations named WHERE named.id=:id)"


LOCK_SELECT_CHAT_CONVERSATIONS = text(f"SELECT c.id FROM chat_conversations c WHERE c.id={REAL_ID} FOR UPDATE")


# The one rule of who may read a conversation: a member of it (`m`) who is still active in a workspace it
# belongs to, which for a group is a single one. No row, no access. Workspace roles are not consulted, so
# administrators get nothing. `seat` is the workspace through which the person reads, and `shared` tells
# whether the other person of a direct chat is active there too: without that it can only be read.
# VI: Quy tắc duy nhất về ai được đọc một cuộc trò chuyện: người tham gia (`m`) còn hoạt động ở một workspace
# VI: mà nó thuộc về, với nhóm thì chỉ có một. Không có dòng nào là không có quyền. Không xét vai trò workspace,
# VI: nên admin không có quyền riêng nào. `seat` là workspace mà người đó đọc qua, còn `shared` cho biết người
# VI: kia của chat riêng có còn hoạt động ở đó không: không còn thì chỉ đọc được.
SEAT = """JOIN LATERAL (SELECT place.workspace_id, (c.kind='group' OR EXISTS(SELECT 1 FROM chat_members other
            JOIN users person ON person.id=other.user_id AND person.status='ACTIVE'
            JOIN workspace_members theirs ON theirs.workspace_id=place.workspace_id AND theirs.user_id=other.user_id AND theirs.status='ACTIVE'
            WHERE other.conversation_id=c.id AND other.user_id<>m.user_id)) AS shared
        FROM chat_conversations place
        JOIN workspace_members mine ON mine.workspace_id=place.workspace_id AND mine.user_id=m.user_id AND mine.status='ACTIVE'
        WHERE place.id=c.id OR place.merged_into_id=c.id
        ORDER BY 2 DESC, (place.id=c.id) DESC, place.id LIMIT 1) seat ON true"""


ACCESS_SELECT_CHAT_CONVERSATIONS = text(f"""SELECT c.*, CAST(:id AS text) AS asked_id, m.muted, m.last_read_seq, seat.workspace_id AS seat_workspace_id, seat.shared
    FROM chat_conversations c
    JOIN chat_members m ON m.conversation_id=c.id AND m.user_id=:user
    {SEAT}
    WHERE c.id={REAL_ID}""")


DIRECT_SELECT_CHAT_CONVERSATIONS = text("SELECT id FROM chat_conversations WHERE direct_key=:direct_key AND merged_into_id IS NULL")


MESSAGE_SELECT_CHAT_MESSAGES = text("SELECT * FROM chat_messages WHERE id=:id")


# Until its first message a direct chat exists only for whoever opened it.
# VI: Trước tin đầu tiên, chat riêng chỉ tồn tại với người đã mở nó.
AUDIENCE_SELECT_CHAT_MEMBERS = text(f"""SELECT m.user_id, m.muted FROM chat_members m
    JOIN chat_conversations c ON c.id=m.conversation_id
    {SEAT}
    JOIN users u ON u.id=m.user_id AND u.status='ACTIVE'
    WHERE m.conversation_id=:id AND (c.kind='group' OR c.last_seq>0 OR c.created_by=m.user_id)""")


ACTIVE_SELECT_WORKSPACE_MEMBERS = text("""SELECT wm.user_id FROM workspace_members wm JOIN users u ON u.id=wm.user_id AND u.status='ACTIVE'
    WHERE wm.workspace_id=:workspace AND wm.status='ACTIVE' AND wm.user_id=ANY(CAST(:users AS text[]))""")


# Ordered by time of joining: the first active one owns the group.
# VI: Xếp theo lúc vào nhóm: người đang hoạt động đầu tiên là chủ nhóm.
MEMBERS_SELECT_CHAT_MEMBERS = text(f"""SELECT m.*, u.name, u.avatar_url, u.last_seen_at,
        (u.status='ACTIVE' AND seat.workspace_id IS NOT NULL) AS active
    FROM chat_members m JOIN chat_conversations c ON c.id=m.conversation_id JOIN users u ON u.id=m.user_id
    LEFT {SEAT}
    WHERE m.conversation_id=ANY(CAST(:ids AS text[])) ORDER BY m.joined_at, m.user_id""")


LISTED = "AND (c.kind='group' OR c.last_seq>0 OR c.created_by=:user)"
SHARED = "AND c.kind='group' AND EXISTS(SELECT 1 FROM chat_members other WHERE other.conversation_id=c.id AND other.user_id=:other)"
ONE = "AND c.id=:id"
MATCHING = LISTED + """ AND (translate(lower(COALESCE(c.name,'')),:accents,:normalized) ILIKE :pattern ESCAPE '\\'
    OR EXISTS(SELECT 1 FROM chat_members other JOIN users person ON person.id=other.user_id
        WHERE other.conversation_id=c.id AND other.user_id<>:user
        AND translate(lower(person.name),:accents,:normalized) ILIKE :pattern ESCAPE '\\'))"""


def conversations_select_chat_conversations_sql(clause: str) -> TextClause:
    # One's own messages never count: where two chats became one, some lie after what was not read yet.
    # Counting stops at 100 so a long absence does not make the list slow; apps show "99+".
    # VI: Tin của chính mình không bao giờ bị đếm: khi hai cuộc được nhập làm một, có tin của mình nằm sau tin
    # VI: chưa đọc. Đếm dừng ở 100 để vắng lâu không làm danh sách chậm; app hiện "99+".
    return text(f"""SELECT c.*, w.id AS seat_workspace_id, w.slug AS workspace_slug, seat.shared, creator.name AS creator_name, m.muted, m.last_read_seq,
            last.id AS last_id, last.content AS last_content, last.author_id AS last_author_id, author.name AS last_author_name,
            last.deleted_at AS last_deleted_at, last.created_at AS last_created_at,
            (SELECT a.filename FROM attachments a WHERE a.workspace_id=c.workspace_id AND a.entity_type='chat-message'
                AND a.entity_id=last.id ORDER BY a.created_at, a.id LIMIT 1) AS last_filename,
            (SELECT count(*) FROM (SELECT 1 FROM chat_messages x WHERE x.conversation_id=c.id AND x.seq>m.last_read_seq
                AND x.author_id<>:user AND x.deleted_at IS NULL LIMIT 100) capped) AS unread,
            EXISTS(SELECT 1 FROM chat_messages x WHERE x.conversation_id=c.id AND x.seq>m.last_read_seq
                AND x.deleted_at IS NULL AND x.mention_ids @> to_jsonb(CAST(:user AS text))) AS mentioned
        FROM chat_members m JOIN chat_conversations c ON c.id=m.conversation_id
        {SEAT}
        JOIN workspaces w ON w.id=seat.workspace_id
        JOIN users creator ON creator.id=c.created_by
        LEFT JOIN chat_messages last ON last.conversation_id=c.id AND last.seq=c.last_seq
        LEFT JOIN users author ON author.id=last.author_id
        WHERE m.user_id=:user {clause}
        ORDER BY c.last_message_at DESC, c.id""")


# A muted conversation counts only the messages that name the person.
# VI: Cuộc trò chuyện đã tắt thông báo chỉ tính các tin nhắc đích danh người đó.
UNREAD_SELECT_CHAT_MESSAGES = text(f"""SELECT count(*) AS messages, count(DISTINCT x.conversation_id) AS conversations
    FROM chat_members m JOIN chat_conversations c ON c.id=m.conversation_id
    {SEAT}
    JOIN chat_messages x ON x.conversation_id=c.id AND x.seq>m.last_read_seq AND x.author_id<>m.user_id AND x.deleted_at IS NULL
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


# `pattern` is a regular expression from `marked_pattern`.
# shortcut: reads every message of the person's own conversations; 20,000 took about 25 ms, and up to 0.4 s for words that
# most of them have. Look at it again when one person has hundreds of thousands. A trigram index took minutes for common words.
# VI: `pattern` là biểu thức chính quy từ `marked_pattern`.
# VI: shortcut: đọc mọi tin trong các cuộc trò chuyện của chính người đó; 20.000 tin mất khoảng 25 ms, và tới 0,4 giây với
# VI: chữ có trong phần lớn số tin. Xem lại khi một người có hàng trăm nghìn tin. Index trigram mất hàng phút với chữ hay gặp.
SEARCH_SELECT_CHAT_MESSAGES = text(f"""SELECT {MESSAGE_COLUMNS}, c.kind AS conversation_kind, c.name AS conversation_name
    FROM chat_members m JOIN chat_messages x ON x.conversation_id=m.conversation_id {MESSAGE_JOINS}
    {SEAT}
    WHERE m.user_id=:user AND x.deleted_at IS NULL
    AND (CAST(:id AS text) IS NULL OR c.id={REAL_ID})
    AND x.content ~ :pattern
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
