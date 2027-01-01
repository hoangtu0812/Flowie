-- 500 chats and 20,000 messages of one person: 300 direct, 200 groups, one of them with 5,000 messages. VI: 500 cuộc và 20.000 tin của một người: 300 chat riêng, 200 nhóm, một nhóm có 5.000 tin.
\set ON_ERROR_STOP on
CREATE TEMP TABLE o AS SELECT u.id AS me, w.id AS w FROM users u, workspaces w WHERE u.email = 'giang@example.test' AND w.name = 'Nhieu du lieu';
INSERT INTO users(id,name,email,status,email_verified_at,created_at,updated_at) SELECT 'mu'||i, 'Nguoi thu '||i, 'mu'||i||'@example.test', 'ACTIVE', now(), now(), now() FROM generate_series(1,300) i;
INSERT INTO workspace_members(id,workspace_id,user_id,status,role,created_at,updated_at) SELECT 'mm'||i, o.w, 'mu'||i, 'ACTIVE', 'MEMBER', now(), now() FROM o, generate_series(1,300) i;
INSERT INTO chat_conversations(id,workspace_id,kind,name,direct_key,last_seq,last_message_at,created_by,created_at)
  SELECT 'mc'||i, o.w, CASE WHEN i<=300 THEN 'direct' ELSE 'group' END, CASE WHEN i>300 THEN 'Nhom so '||i END, CASE WHEN i<=300 THEN least(o.me COLLATE "C",('mu'||i) COLLATE "C")||':'||greatest(o.me COLLATE "C",('mu'||i) COLLATE "C") END, CASE WHEN i=500 THEN 5030 ELSE 30 END, now() - (500-i) * interval '1 minute', o.me, now() - interval '60 days' FROM o, generate_series(1,500) i;
INSERT INTO chat_members(conversation_id,user_id,joined_at,last_read_seq) SELECT 'mc'||i, o.me, now(), CASE WHEN i%5=0 AND i<500 THEN 20 WHEN i=500 THEN 5030 ELSE 30 END FROM o, generate_series(1,500) i;
INSERT INTO chat_members(conversation_id,user_id,joined_at,last_read_seq) SELECT 'mc'||i, 'mu'||i, now(), 30 FROM generate_series(1,300) i;
INSERT INTO chat_members(conversation_id,user_id,joined_at,last_read_seq) SELECT 'mc'||i, 'mu'||(1+(i*7+k)%300), now(), 30 FROM generate_series(301,500) i, generate_series(0,11) k;
INSERT INTO chat_messages(id,conversation_id,seq,author_id,content,client_key,created_at)
  SELECT 'mt'||i||'x'||s, 'mc'||i, s, CASE WHEN s%3=0 THEN o.me WHEN i<=300 THEN 'mu'||i ELSE 'mu'||(1+(i*7+s%12)%300) END, 'Tin so '||s||' cua cuoc '||i||repeat(' noi dung dai hon mot chut', s%4), 'key-'||i||'-'||s, now() - (500-i)*interval '1 minute' - ((CASE WHEN i=500 THEN 5030 ELSE 30 END)-s)*interval '20 seconds'
  FROM o, generate_series(1,500) i, LATERAL generate_series(1, CASE WHEN i=500 THEN 5030 ELSE 30 END) s;
ANALYZE;
SELECT (SELECT count(*) FROM chat_conversations) AS chats, (SELECT count(*) FROM chat_messages) AS messages;
