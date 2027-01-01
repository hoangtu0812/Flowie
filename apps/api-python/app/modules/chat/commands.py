"""Write SQL statements of this package, kept in one place for schema review.

VI: Các câu SQL ghi của package này, gom một chỗ để rà khi schema đổi.
"""

from sqlalchemy import text

from .queries import READABLE_ISSUE

# One at a time per pair of people, so opening a chat from two workspaces at once gives one chat.
# VI: Mỗi cặp người một lần, để hai người cùng mở chat từ hai workspace chỉ ra một cuộc.
DIRECT_LOCK = text("SELECT pg_advisory_xact_lock(hashtextextended('chat-direct:' || :direct_key, 0))")


CREATE_INSERT_CHAT_CONVERSATIONS = text("""INSERT INTO chat_conversations(id, workspace_id, kind, name, direct_key, last_message_at, created_by, created_at)
    VALUES (:id, :workspace, :kind, :name, :direct_key, :now, :user, :now)""")


# Whoever joins later starts with nothing unread but may read everything before.
# VI: Người vào sau bắt đầu với 0 tin chưa đọc nhưng đọc được mọi tin trước đó.
ADD_INSERT_CHAT_MEMBERS = text("""INSERT INTO chat_members(conversation_id, user_id, joined_at, last_read_seq)
    SELECT c.id, person, :joined_at, c.last_seq FROM chat_conversations c, unnest(CAST(:users AS text[])) AS person
    WHERE c.id=:id ON CONFLICT (conversation_id, user_id) DO NOTHING""")


REMOVE_DELETE_CHAT_MEMBERS = text("DELETE FROM chat_members WHERE conversation_id=:id AND user_id=:user RETURNING user_id")


RENAME_UPDATE_CHAT_CONVERSATIONS = text("UPDATE chat_conversations SET name=:name WHERE id=:id")


MUTE_UPDATE_CHAT_MEMBERS = text("UPDATE chat_members SET muted=:muted WHERE conversation_id=:id AND user_id=:user")


# Never moves back and never past the newest message, whatever number an app sends.
# VI: Không bao giờ lùi và không vượt quá tin mới nhất, dù app gửi số nào.
READ_UPDATE_CHAT_MEMBERS = text("""UPDATE chat_members m SET last_read_seq=LEAST(:seq, c.last_seq), last_read_at=:now
    FROM chat_conversations c WHERE c.id=m.conversation_id AND m.conversation_id=:id AND m.user_id=:user
    AND m.last_read_seq<LEAST(:seq, c.last_seq) RETURNING m.last_read_seq, c.last_seq""")


READ_UPDATE_NOTIFICATIONS = text("""UPDATE notifications SET read_at=:now
    WHERE workspace_id=:workspace AND user_id=:user AND entity_type='chat' AND entity_id=:id AND read_at IS NULL""")


NEXT_UPDATE_CHAT_CONVERSATIONS = text(
    "UPDATE chat_conversations SET last_seq=last_seq+1, last_message_at=:now WHERE id=:id RETURNING last_seq"
)


SEND_INSERT_CHAT_MESSAGES = text("""INSERT INTO chat_messages(id, conversation_id, seq, author_id, content, reply_to_id, mention_ids, client_key, created_at)
    VALUES (:id, :conversation, :seq, :user, :content, :reply_to, CAST(:mentions AS jsonb), :key, :now)""")


ATTACH_UPDATE_ATTACHMENTS = text("""UPDATE attachments SET entity_type='chat-message', entity_id=:message
    WHERE id=ANY(CAST(:ids AS text[])) AND workspace_id=:workspace AND entity_type='chat-draft' AND entity_id=:draft RETURNING id""")


# Only issues the writer can open become cards, so typing codes does not reveal which ones exist.
# Two workspaces may use the same code: the one of the conversation wins.
# VI: Chỉ issue mà người viết mở được mới thành thẻ, nên gõ mã không làm lộ mã nào có thật. Hai workspace
# VI: có thể trùng mã: lấy issue thuộc workspace của cuộc trò chuyện.
LINK_TEXT_INSERT_CHAT_MESSAGE_ISSUES = text(f"""INSERT INTO chat_message_issues(message_id, issue_id, from_text, created_at)
    SELECT DISTINCT ON (i.identifier) CAST(:message AS text), i.id, true, CAST(:now AS timestamp) FROM issues i LEFT JOIN teams t ON t.id=i.team_id
    WHERE i.identifier=ANY(CAST(:identifiers AS text[])) AND {READABLE_ISSUE}
    ORDER BY i.identifier, (i.workspace_id=:workspace) DESC, i.id
    ON CONFLICT (message_id, issue_id) DO NOTHING""")


LINK_INSERT_CHAT_MESSAGE_ISSUES = text(f"""INSERT INTO chat_message_issues(message_id, issue_id, from_text, created_at)
    SELECT :message, i.id, false, :now FROM issues i LEFT JOIN teams t ON t.id=i.team_id
    WHERE i.id=:issue AND {READABLE_ISSUE}
    ON CONFLICT (message_id, issue_id) DO UPDATE SET from_text=false RETURNING issue_id""")


UNLINK_TEXT_DELETE_CHAT_MESSAGE_ISSUES = text("DELETE FROM chat_message_issues WHERE message_id=:message AND from_text")


EDIT_UPDATE_CHAT_MESSAGES = text(
    "UPDATE chat_messages SET content=:content, mention_ids=CAST(:mentions AS jsonb), edited_at=:now WHERE id=:id"
)


REMOVE_UPDATE_CHAT_MESSAGES = text("UPDATE chat_messages SET content='', mention_ids='[]'::jsonb, deleted_at=:now WHERE id=:id AND deleted_at IS NULL")


REMOVE_DELETE_CHAT_REACTIONS = text("DELETE FROM chat_reactions WHERE message_id=:id")


REMOVE_DELETE_ATTACHMENTS = text(
    "DELETE FROM attachments WHERE workspace_id=:workspace AND entity_type='chat-message' AND entity_id=:id RETURNING object_key"
)


TOGGLE_DELETE_CHAT_REACTIONS = text(
    "DELETE FROM chat_reactions WHERE message_id=:id AND user_id=:user AND emoji=:emoji RETURNING emoji"
)


TOGGLE_INSERT_CHAT_REACTIONS = text("""INSERT INTO chat_reactions(message_id, user_id, emoji, created_at) VALUES (:id, :user, :emoji, :now)
    ON CONFLICT (message_id, user_id, emoji) DO NOTHING""")
