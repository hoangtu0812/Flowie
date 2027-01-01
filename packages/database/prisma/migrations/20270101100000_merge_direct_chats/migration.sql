-- One direct chat per pair of people for the whole server (DTD-2434). Chats the same two people have in
-- several workspaces become one; the others stay as rows that only point to it. No message is deleted.
-- Stop the api and back up the database first. Everything here is one transaction: when a check at the end
-- fails, nothing has changed.
-- VI: Mỗi cặp người một cuộc chat riêng trên toàn máy chủ (DTD-2434). Các cuộc mà cùng hai người có ở nhiều
-- VI: workspace được nhập làm một; những cuộc còn lại ở lại thành dòng chỉ trỏ tới nó. Không tin nào bị xoá.
-- VI: Dừng api và sao lưu cơ sở dữ liệu trước. Tất cả nằm trong một giao dịch: một bước kiểm cuối mà sai thì
-- VI: không có gì thay đổi.

-- AlterTable
ALTER TABLE "chat_conversations" ADD COLUMN "merged_into_id" TEXT;

-- CreateIndex
CREATE INDEX "chat_conversations_merged_into_id_idx" ON "chat_conversations"("merged_into_id");

-- AddForeignKey
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_merged_into_id_fkey" FOREIGN KEY ("merged_into_id") REFERENCES "chat_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DO $merge$
DECLARE
  before_state TEXT;
  after_state TEXT;
  -- Everything about the messages that must be the same afterwards. VI: Mọi thứ của tin nhắn phải giữ nguyên sau khi nhập.
  state_query CONSTANT TEXT := $state$
    SELECT concat_ws('|',
      (SELECT concat(count(*), ':', md5(string_agg(md5(ROW(x.id, x.author_id, x.content, x.reply_to_id, x.mention_ids, x.edited_at, x.deleted_at, x.created_at)::text), '' ORDER BY x.id))) FROM chat_messages x),
      (SELECT concat(count(*), ':', md5(string_agg(md5(r::text), '' ORDER BY r.message_id, r.user_id, r.emoji))) FROM chat_reactions r),
      (SELECT concat(count(*), ':', md5(string_agg(md5(l::text), '' ORDER BY l.message_id, l.issue_id))) FROM chat_message_issues l),
      (SELECT concat(count(*), ':', md5(string_agg(md5(ROW(a.id, a.object_key, a.entity_type, a.uploaded_by)::text), '' ORDER BY a.id))) FROM attachments a WHERE a.entity_type IN ('chat-message', 'chat-draft')))
  $state$;
BEGIN
  LOCK TABLE chat_conversations, chat_members, chat_messages, attachments, notifications, notification_outbox IN SHARE ROW EXCLUSIVE MODE;
  EXECUTE state_query INTO before_state;

  -- Of each pair's chats the one with the most messages is kept, then the oldest.
  -- VI: Trong các cuộc của mỗi cặp, giữ cuộc có nhiều tin nhất, rồi tới cuộc cũ nhất.
  CREATE TEMPORARY TABLE merge_chat ON COMMIT DROP AS
    SELECT ranked.id, ranked.kept_id, ranked.messages, kept.workspace_id AS kept_workspace_id
    FROM (SELECT c.id, count(*) OVER (PARTITION BY c.direct_key) AS chats, sizes.messages,
            first_value(c.id) OVER (PARTITION BY c.direct_key ORDER BY sizes.messages DESC, c.created_at, c.id) AS kept_id
          FROM chat_conversations c CROSS JOIN LATERAL (SELECT count(*) AS messages FROM chat_messages x WHERE x.conversation_id = c.id) sizes
          WHERE c.direct_key IS NOT NULL AND c.merged_into_id IS NULL) ranked
    JOIN chat_conversations kept ON kept.id = ranked.kept_id
    WHERE ranked.chats > 1;

  -- New numbers by time of sending. A message never comes before one that was above it in its old chat, even
  -- when the clock had gone back: it takes the latest time reached so far.
  -- VI: Số mới theo thời gian gửi. Một tin không bao giờ đứng trước tin từng nằm trên nó ở cuộc cũ, kể cả khi
  -- VI: đồng hồ từng lùi: nó lấy thời gian muộn nhất đã đạt tới lúc đó.
  CREATE TEMPORARY TABLE merge_message ON COMMIT DROP AS
    SELECT timed.id, timed.conversation_id, timed.author_id, timed.deleted_at, timed.client_key, timed.kept_id, timed.old_seq,
      row_number() OVER (PARTITION BY timed.kept_id ORDER BY timed.reached, timed.conversation_id, timed.old_seq)::integer AS new_seq
    FROM (SELECT x.id, x.conversation_id, x.author_id, x.deleted_at, x.client_key, x.seq AS old_seq, m.kept_id,
            max(x.created_at) OVER (PARTITION BY x.conversation_id ORDER BY x.seq) AS reached
          FROM chat_messages x JOIN merge_chat m ON m.id = x.conversation_id) timed;

  -- Messages someone had not read: others' ones after their mark. VI: Tin một người chưa đọc: tin của người khác nằm sau mốc của họ.
  CREATE TEMPORARY TABLE merge_unread ON COMMIT DROP AS
    SELECT x.kept_id, p.user_id, x.new_seq FROM merge_message x
    JOIN chat_members p ON p.conversation_id = x.conversation_id AND x.old_seq > p.last_read_seq AND x.author_id <> p.user_id
    WHERE x.deleted_at IS NULL;

  -- Each person reads up to just before the first message they had not read, so none is taken as read. The
  -- chat stays muted only when it was muted wherever something was written.
  -- VI: Mỗi người đã đọc tới ngay trước tin đầu tiên họ chưa đọc, nên không tin nào bị coi là đã đọc. Chỉ
  -- VI: giữ tắt thông báo khi đã tắt ở mọi cuộc có tin.
  CREATE TEMPORARY TABLE merge_member ON COMMIT DROP AS
    SELECT m.kept_id, p.user_id, min(p.joined_at) AS joined_at, max(p.last_read_at) AS last_read_at,
      COALESCE(bool_and(p.muted) FILTER (WHERE m.messages > 0), bool_and(p.muted)) AS muted,
      COALESCE((SELECT min(u.new_seq) - 1 FROM merge_unread u WHERE u.kept_id = m.kept_id AND u.user_id = p.user_id),
        (SELECT count(*) FROM merge_message x WHERE x.kept_id = m.kept_id))::integer AS last_read_seq
    FROM chat_members p JOIN merge_chat m ON m.id = p.conversation_id GROUP BY m.kept_id, p.user_id;

  -- The key only stops a retried send from posting twice; where two messages share one, the first keeps it.
  -- VI: Khoá này chỉ để lần gửi lại không tạo hai tin; hai tin trùng khoá thì tin trước giữ khoá.
  UPDATE chat_messages x SET client_key = NULL FROM merge_message moved
    WHERE moved.id = x.id AND EXISTS (SELECT 1 FROM merge_message earlier WHERE earlier.kept_id = moved.kept_id
      AND earlier.author_id = moved.author_id AND earlier.client_key = moved.client_key AND earlier.new_seq < moved.new_seq);

  -- Negative first: no two messages of a chat may hold the same number, not even for a moment.
  -- VI: Ghi số âm trước: hai tin của một cuộc không được cùng số, dù chỉ trong chốc lát.
  UPDATE chat_messages x SET conversation_id = moved.kept_id, seq = -moved.new_seq FROM merge_message moved WHERE moved.id = x.id;
  UPDATE chat_messages x SET seq = -x.seq FROM merge_message moved WHERE moved.id = x.id;

  -- A file belongs to the workspace of its chat; the stored object does not move.
  -- VI: Tệp thuộc workspace của cuộc trò chuyện; object trong kho không di chuyển.
  UPDATE attachments a SET workspace_id = m.kept_workspace_id FROM merge_message moved JOIN merge_chat m ON m.id = moved.conversation_id
    WHERE a.entity_type = 'chat-message' AND a.entity_id = moved.id;
  UPDATE attachments a SET workspace_id = m.kept_workspace_id, entity_id = m.kept_id || ':' || split_part(a.entity_id, ':', 2) FROM merge_chat m
    WHERE a.entity_type = 'chat-draft' AND split_part(a.entity_id, ':', 1) = m.id AND m.id <> m.kept_id;

  -- Notices stay in the Inbox they are in and lead to the kept chat; so do those still waiting to be sent.
  -- VI: Thông báo ở nguyên Inbox của nó và dẫn tới cuộc được giữ; thông báo còn chờ gửi cũng vậy.
  UPDATE notifications n SET entity_id = m.kept_id, data = replace(n.data::text, m.id, m.kept_id)::jsonb FROM merge_chat m
    WHERE n.entity_type = 'chat' AND n.entity_id = m.id AND m.id <> m.kept_id;
  UPDATE notification_outbox o SET payload = replace(o.payload::text, m.id, m.kept_id)::jsonb FROM merge_chat m
    WHERE o.delivered_at IS NULL AND m.id <> m.kept_id AND strpos(o.payload::text, m.id) > 0;

  INSERT INTO chat_members (conversation_id, user_id, joined_at, muted, last_read_seq, last_read_at)
    SELECT kept_id, user_id, joined_at, muted, last_read_seq, last_read_at FROM merge_member
    ON CONFLICT (conversation_id, user_id) DO UPDATE SET joined_at = EXCLUDED.joined_at, muted = EXCLUDED.muted,
      last_read_seq = EXCLUDED.last_read_seq, last_read_at = EXCLUDED.last_read_at;
  DELETE FROM chat_members p USING merge_chat m WHERE p.conversation_id = m.id AND m.id <> m.kept_id;

  UPDATE chat_conversations c SET last_seq = merged.messages, last_message_at = merged.last_message_at, created_at = merged.created_at
    FROM (SELECT m.kept_id, sum(m.messages)::integer AS messages, min(old.created_at) AS created_at,
            COALESCE(max(old.last_message_at) FILTER (WHERE m.messages > 0), max(old.last_message_at)) AS last_message_at
          FROM merge_chat m JOIN chat_conversations old ON old.id = m.id GROUP BY m.kept_id) merged
    WHERE c.id = merged.kept_id;
  UPDATE chat_conversations c SET merged_into_id = m.kept_id, last_seq = 0 FROM merge_chat m WHERE c.id = m.id AND m.id <> m.kept_id;

  -- Checks. Any of them failing undoes the whole migration. VI: Các bước kiểm. Sai một bước là huỷ toàn bộ migration.
  EXECUTE state_query INTO after_state;
  IF after_state IS DISTINCT FROM before_state THEN
    RAISE EXCEPTION 'Merging direct chats changed messages, reactions, cards or files: % became %', before_state, after_state;
  END IF;
  IF EXISTS (SELECT 1 FROM merge_chat m JOIN chat_conversations c ON c.id = m.kept_id LEFT JOIN chat_messages x ON x.conversation_id = c.id
      WHERE m.id = m.kept_id GROUP BY c.id
      HAVING count(x.id) <> c.last_seq OR COALESCE(min(x.seq), 1) <> 1 OR COALESCE(max(x.seq), 0) <> c.last_seq) THEN
    RAISE EXCEPTION 'Merging direct chats left numbers of messages that do not run from 1 to the last one';
  END IF;
  IF EXISTS (SELECT 1 FROM (SELECT x.seq, lag(x.seq) OVER (PARTITION BY moved.conversation_id ORDER BY moved.old_seq) AS above
      FROM merge_message moved JOIN chat_messages x ON x.id = moved.id) ordered WHERE ordered.above > ordered.seq) THEN
    RAISE EXCEPTION 'Merging direct chats changed the order of messages within a chat';
  END IF;
  IF EXISTS (SELECT 1 FROM merge_unread u JOIN chat_members p ON p.conversation_id = u.kept_id AND p.user_id = u.user_id WHERE p.last_read_seq >= u.new_seq) THEN
    RAISE EXCEPTION 'Merging direct chats marked an unread message as read';
  END IF;
  IF EXISTS (SELECT 1 FROM chat_conversations c WHERE c.merged_into_id IS NOT NULL AND (
      EXISTS (SELECT 1 FROM chat_members p WHERE p.conversation_id = c.id) OR EXISTS (SELECT 1 FROM chat_messages x WHERE x.conversation_id = c.id))) THEN
    RAISE EXCEPTION 'Merging direct chats left people or messages in a merged chat';
  END IF;
  IF EXISTS (SELECT 1 FROM merge_message moved JOIN chat_messages x ON x.id = moved.id JOIN chat_conversations c ON c.id = x.conversation_id
      JOIN attachments a ON a.entity_type = 'chat-message' AND a.entity_id = x.id WHERE a.workspace_id <> c.workspace_id) THEN
    RAISE EXCEPTION 'Merging direct chats left a file in another workspace than its chat';
  END IF;

  DROP TABLE merge_chat, merge_message, merge_unread, merge_member;
END
$merge$;

-- Prisma cannot declare a partial unique index, so this rule lives only here: two people share one chat, and
-- any number of rows that point to it.
-- VI: Prisma không khai báo được unique index một phần, nên quy tắc này chỉ nằm ở đây: hai người có một cuộc
-- VI: trò chuyện chung, và bao nhiêu dòng trỏ tới nó cũng được.
CREATE UNIQUE INDEX "chat_conversations_direct_key_key" ON "chat_conversations"("direct_key") WHERE "merged_into_id" IS NULL;
