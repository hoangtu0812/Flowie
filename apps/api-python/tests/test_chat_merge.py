"""The migration that merges the direct chats two people have in several workspaces, run on old data.

VI: Migration nhập các cuộc chat riêng mà hai người có ở nhiều workspace, chạy trên dữ liệu cũ.
"""
import asyncio
import json
import os
from datetime import datetime, timedelta
from pathlib import Path

import pytest

from app.core.config import _async_database_url
from app.core.identifiers import cuid

pytestmark = pytest.mark.skipif(not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database is not configured")
MERGE = "20270101100000_merge_direct_chats"
START = datetime(2026, 12, 1)


def at(minute):
    return START + timedelta(minutes=minute)


async def old_data(db):
    """An and Binh have three chats, one of them empty; An and Chi one; Binh and Chi two empty ones; and there is a group.
    VI: An và Bình có ba cuộc, một cuộc trống; An và Chi một cuộc; Bình và Chi hai cuộc trống; và có một nhóm.
    """
    for user in ("an", "binh", "chi"):
        await db.execute("INSERT INTO users(id,email,name,status,created_at,updated_at) VALUES ($1,$1||'@example.test',$1,'ACTIVE',now(),now())", user)
    await db.execute("INSERT INTO organizations(id,name,slug,owner_id,created_at,updated_at) VALUES ('org','Org','org','an',now(),now())")
    for space in ("ws-1", "ws-2", "ws-3"):
        await db.execute("INSERT INTO workspaces(id,organization_id,name,slug,created_at,updated_at) VALUES ($1,'org',$1,$1,now(),now())", space)
    await db.execute("INSERT INTO issue_statuses(id,workspace_id,name,category,color,created_at,updated_at) VALUES ('status','ws-2','Started','STARTED','gray',now(),now())")
    await db.execute("""INSERT INTO issues(id,workspace_id,status_id,identifier,number,title,priority,creator_id,created_at,updated_at)
        VALUES ('issue','ws-2','status','TWO-1',1,'Task','NONE','an',now(),now())""")
    people = {"an:binh": ("an", "binh"), "an:chi": ("an", "chi"), "binh:chi": ("binh", "chi")}
    for chat, space, key, last_seq, last_at, created in [
        ("chat-1", "ws-1", "an:binh", 5, 40, 0), ("chat-2", "ws-2", "an:binh", 4, 50, -9), ("chat-3", "ws-3", "an:binh", 0, 90, 90),
        ("single", "ws-1", "an:chi", 1, 3, 0), ("empty-1", "ws-1", "binh:chi", 0, 7, 7), ("empty-2", "ws-2", "binh:chi", 0, 6, 6), ("group", "ws-2", None, 1, 4, 0),
    ]:
        await db.execute("INSERT INTO chat_conversations(id,workspace_id,kind,direct_key,last_seq,last_message_at,created_by,created_at) VALUES ($1,$2,$3,$4,$5,$6,'binh',$7)",
            chat, space, "direct" if key else "group", key, last_seq, at(last_at), at(created))
        for user in people.get(key, ("an", "binh", "chi")):
            await db.execute("INSERT INTO chat_members(conversation_id,user_id,joined_at) VALUES ($1,$2,$3)", chat, user, at(created))
    for chat, user, read, muted in [
        # An has not read a deleted message of chat-1 and one of chat-2. Binh has not read two of chat-1.
        # VI: An chưa đọc một tin đã xoá ở chat-1 và một tin ở chat-2. Bình chưa đọc hai tin ở chat-1.
        ("chat-1", "an", 3, True), ("chat-2", "an", 2, False), ("chat-1", "binh", 2, True), ("chat-2", "binh", 4, True), ("chat-3", "an", 0, True),
    ]:
        await db.execute("UPDATE chat_members SET last_read_seq=$3, muted=$4, last_read_at=$5 WHERE conversation_id=$1 AND user_id=$2", chat, user, read, muted, at(read))
    for name, chat, seq, author, minute, reply, key, deleted in [
        ("one-1", "chat-1", 1, "an", 0, None, "same", False), ("one-2", "chat-1", 2, "binh", 10, None, None, False),
        # The clock had gone back. VI: Đồng hồ từng lùi.
        ("one-3", "chat-1", 3, "an", 5, "one-2", "own", False), ("one-4", "chat-1", 4, "binh", 30, None, None, True), ("one-5", "chat-1", 5, "an", 40, None, None, False),
        ("two-1", "chat-2", 1, "an", 1, None, "same", False), ("two-2", "chat-2", 2, "binh", 10, None, "same", False),
        ("two-3", "chat-2", 3, "binh", 20, "two-1", None, False), ("two-4", "chat-2", 4, "an", 50, None, None, False),
        ("single-1", "single", 1, "an", 3, None, "same", False), ("group-1", "group", 1, "chi", 4, None, None, False),
    ]:
        await db.execute("""INSERT INTO chat_messages(id,conversation_id,seq,author_id,content,reply_to_id,client_key,deleted_at,created_at)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)""", name, chat, seq, author, "" if deleted else f"Text of {name}", reply, key, at(minute) if deleted else None, at(minute))
    await db.execute("INSERT INTO chat_reactions(message_id,user_id,emoji) VALUES ('two-3','an','👍'),('group-1','an','👍')")
    await db.execute("INSERT INTO chat_message_issues(message_id,issue_id,from_text) VALUES ('two-3','issue',true)")
    for name, space, kind, parent in [
        ("file-1", "ws-1", "chat-message", "one-1"), ("file-2", "ws-2", "chat-message", "two-3"), ("file-group", "ws-2", "chat-message", "group-1"),
        ("draft-2", "ws-2", "chat-draft", "chat-2:an"), ("draft-group", "ws-2", "chat-draft", "group:an"), ("other", "ws-2", "issue", "issue"),
    ]:
        await db.execute("INSERT INTO attachments(id,workspace_id,uploaded_by,entity_type,entity_id,object_key,filename,mime_type,size) VALUES ($1,$2,'an',$3,$4,$2||'/an/'||$1,$1,'text/plain',1)", name, space, kind, parent)
    for name, chat, message in [("note-2", "chat-2", "two-3"), ("note-group", "group", "group-1")]:
        data = json.dumps({"title": "Chat", "entityPath": f"/chat/{chat}?message={message}"})
        await db.execute("INSERT INTO notifications(id,workspace_id,user_id,type,entity_type,entity_id,data) VALUES ($1,'ws-2','an','chat.mention','chat',$2,$3::jsonb)", name, chat, data)
        await db.execute("INSERT INTO notification_outbox(id,workspace_id,payload) VALUES ($1,'ws-2',$2::jsonb)", name, json.dumps({"records": [{"entity_id": chat, "data": data}]}))


async def everything(db):
    tables = ("chat_conversations", "chat_members", "chat_messages", "chat_reactions", "chat_message_issues", "attachments", "notifications", "notification_outbox")
    return {table: await db.fetchval(f"SELECT jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text)::text FROM {table} t") for table in tables}


def test_direct_chats_of_the_same_two_people_become_one():
    asyncio.run(merge_old_data())


async def merge_old_data():
    import asyncpg

    url = _async_database_url(os.environ["MCP_TEST_DATABASE_URL"]).replace("postgresql+asyncpg://", "postgresql://")
    db = await asyncpg.connect(url)
    transaction = db.transaction()
    await transaction.start()
    try:
        schema = "merge_" + cuid()
        await db.execute(f'CREATE SCHEMA "{schema}"')
        await db.execute(f'SET LOCAL search_path TO "{schema}"')
        migrations = Path(__file__).resolve().parents[3] / "packages/database/prisma/migrations"
        for path in sorted(migrations.glob("*/migration.sql")):
            if path.parent.name < MERGE:
                await db.execute(path.read_text(encoding="utf-8"))
        merge = (migrations / MERGE / "migration.sql").read_text(encoding="utf-8")
        await old_data(db)
        before = await everything(db)

        # Something that spoils a message on the way makes it undo itself, column included.
        # VI: Có gì làm hỏng một tin giữa chừng thì migration tự huỷ, kể cả cột mới.
        await db.execute("CREATE FUNCTION spoil() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.content := NEW.content || '!'; RETURN NEW; END $$")
        await db.execute("CREATE TRIGGER spoil BEFORE UPDATE ON chat_messages FOR EACH ROW EXECUTE FUNCTION spoil()")
        with pytest.raises(asyncpg.RaiseError, match="changed messages"):
            async with db.transaction():
                await db.execute(merge)
        await db.execute("DROP TRIGGER spoil ON chat_messages")
        assert await everything(db) == before

        await db.execute(merge)
        chats = {row["id"]: row for row in await db.fetch("SELECT * FROM chat_conversations")}
        assert {name: row["merged_into_id"] for name, row in chats.items()} == {
            "chat-1": None, "chat-2": "chat-1", "chat-3": "chat-1", "single": None, "empty-1": "empty-2", "empty-2": None, "group": None,
        }
        kept = chats["chat-1"]
        assert (kept["workspace_id"], kept["last_seq"], kept["last_message_at"], kept["created_at"]) == ("ws-1", 9, at(50), at(-9))
        rows = await db.fetch("SELECT * FROM chat_messages WHERE conversation_id='chat-1' ORDER BY seq")
        assert [row["seq"] for row in rows] == list(range(1, 10))
        assert [row["id"] for row in rows] == ["one-1", "two-1", "one-2", "one-3", "two-2", "two-3", "one-4", "one-5", "two-4"]
        said = {row["id"]: row for row in rows}
        assert {name: row["client_key"] for name, row in said.items() if row["client_key"]} == {"one-1": "same", "one-3": "own", "two-2": "same"}
        assert (said["two-3"]["reply_to_id"], said["one-3"]["reply_to_id"], said["two-3"]["content"], said["two-3"]["created_at"]) == ("two-1", "one-2", "Text of two-3", at(20))
        # An: everything before two-3; Binh: everything before one-3. VI: An: mọi tin trước two-3; Bình: mọi tin trước one-3.
        members = {row["user_id"]: row for row in await db.fetch("SELECT * FROM chat_members WHERE conversation_id='chat-1'")}
        assert {name: (row["last_read_seq"], row["muted"], row["joined_at"], row["last_read_at"]) for name, row in members.items()} == {
            "an": (5, False, at(-9), at(3)), "binh": (3, True, at(-9), at(4)),
        }
        assert await db.fetchval("SELECT count(*) FROM chat_members WHERE conversation_id IN ('chat-2','chat-3','empty-1')") == 0
        assert {row["id"]: (row["workspace_id"], row["entity_id"], row["object_key"]) for row in await db.fetch("SELECT * FROM attachments")} == {
            "file-1": ("ws-1", "one-1", "ws-1/an/file-1"), "file-2": ("ws-1", "two-3", "ws-2/an/file-2"), "file-group": ("ws-2", "group-1", "ws-2/an/file-group"),
            "draft-2": ("ws-1", "chat-1:an", "ws-2/an/draft-2"), "draft-group": ("ws-2", "group:an", "ws-2/an/draft-group"), "other": ("ws-2", "issue", "ws-2/an/other"),
        }
        notes = {row["id"]: (row["workspace_id"], row["entity_id"], row["path"]) for row in await db.fetch("SELECT id,workspace_id,entity_id,data->>'entityPath' AS path FROM notifications")}
        assert notes == {"note-2": ("ws-2", "chat-1", "/chat/chat-1?message=two-3"), "note-group": ("ws-2", "group", "/chat/group?message=group-1")}
        waiting = {row["id"]: row["payload"] for row in await db.fetch("SELECT id,payload::text AS payload FROM notification_outbox")}
        assert "chat-2" not in waiting["note-2"] and waiting["note-2"].count("chat-1") == 2 and waiting["note-group"].count("group") > 1
        # Chats with no twin are as they were. VI: Cuộc không trùng ai thì y như cũ.
        after = await everything(db)
        for name in ("single", "group"):
            old = [row for row in json.loads(before["chat_messages"]) if row["conversation_id"] == name]
            assert old == [row for row in json.loads(after["chat_messages"]) if row["conversation_id"] == name]
        for table in ("chat_reactions", "chat_message_issues"):
            assert after[table] == before[table]

        # Once more changes nothing, and a second chat of the two is refused; a row that points to it is not.
        # VI: Chạy thêm lần nữa không đổi gì, và cuộc thứ hai của hai người bị từ chối; dòng trỏ tới nó thì được.
        await db.execute(merge[merge.index("DO $merge$"):merge.index("$merge$;") + len("$merge$;")])
        assert await everything(db) == after
        twin = "INSERT INTO chat_conversations(id,workspace_id,kind,direct_key,merged_into_id,created_by) VALUES ('twin','ws-2','direct','an:chi',$1,'an')"
        with pytest.raises(asyncpg.UniqueViolationError):
            async with db.transaction():
                await db.execute(twin, None)
        await db.execute(twin, "single")
    finally:
        await transaction.rollback()
        await db.close()
