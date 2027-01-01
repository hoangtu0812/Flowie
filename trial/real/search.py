# A search in Chat, three ways: as it is, by a pattern that has every mark in it, and with an index. VI: Tìm trong Chat bằng ba cách: như hiện tại, bằng mẫu có sẵn mọi dấu, và với chỉ mục.
import asyncio
import time
from statistics import median

from sqlalchemy import text

from app.core.config import Settings
from app.core.pagination import literal_search
from app.db.session import create_session_factory
from app.modules.chat import api, queries

OLD = "translate(lower(x.content),:accents,:normalized) ILIKE :pattern ESCAPE '\\'"
FOLD = f"translate(lower(x.content),'{api.VIETNAMESE}','{api.NORMALIZED}')"
OTHERS = """INSERT INTO chat_conversations(id,workspace_id,kind,name,last_seq,last_message_at,created_by,created_at)
  SELECT 'zc'||i, w.id, 'group', 'Phong khac '||i, 1000, now(), 'mu1', now() FROM generate_series(1,{rooms}) i, (SELECT id FROM workspaces WHERE name='Nhieu du lieu') w;
INSERT INTO chat_members(conversation_id,user_id,joined_at,last_read_seq) SELECT 'zc'||i, 'mu'||k, now(), 0 FROM generate_series(1,{rooms}) i, generate_series(1,12) k;
INSERT INTO chat_messages(id,conversation_id,seq,author_id,content,client_key,created_at)
  SELECT 'zt'||i||'x'||s, 'zc'||i, s, 'mu'||(1+s%12), 'Để mai anh xem lại kế hoạch số '||s||' của phòng '||i||repeat(', nhớ gửi biên bản trước giờ họp', s%4), 'z'||i||'-'||s, now()-(s*i)*interval '1 second' FROM generate_series(1,{rooms}) i, generate_series(1,1000) s"""
MARKS: dict[str, str] = {}
for marked, plain in zip(api.VIETNAMESE, api.NORMALIZED, strict=True):
    MARKS[plain] = MARKS.get(plain, "") + marked


def regex(query: str) -> str:
    return "".join(f"[{one}{one.upper()}{MARKS.get(one, '')}]" if one.isalpha() else "\\" + one if one.isascii() and not one.isalnum() else one for one in query)


async def main() -> None:
    factory, engine = create_session_factory(Settings.from_environment())
    sql = str(queries.SEARCH_SELECT_CHAT_MESSAGES)
    assert OLD in sql
    # The chats of the person first: words are compared only in those, whatever plan is chosen. VI: Lấy các cuộc của người tìm trước: chỉ so chữ trong đó, dù kế hoạch nào được chọn.
    joined = "FROM chat_members m JOIN chat_messages x ON x.conversation_id=m.conversation_id "
    assert joined in sql and "AND " + OLD in sql
    own = sql.replace("    AND " + OLD + "\n", "").replace(joined, f"FROM chat_members m JOIN LATERAL (SELECT * FROM chat_messages x WHERE x.conversation_id=m.conversation_id AND x.deleted_at IS NULL AND {OLD} OFFSET 0) x ON true ")
    assert OLD in own and own.count(":pattern") == 1
    cte = sql.replace("    AND " + OLD + "\n", "").replace(joined, f"FROM chat_members m JOIN theirs x ON x.conversation_id=m.conversation_id ")
    cte = "WITH theirs AS MATERIALIZED (SELECT x.* FROM chat_members m JOIN chat_messages x ON x.conversation_id=m.conversation_id WHERE m.user_id=:user AND x.deleted_at IS NULL) " + cte.replace("    ORDER BY x.created_at", f"    AND {OLD}\n    ORDER BY x.created_at")
    assert OLD in cte
    ways = {
        "as it is": (sql, lambda q: {"pattern": literal_search(q), "accents": api.VIETNAMESE, "normalized": api.NORMALIZED}),
        "pattern": (sql.replace(OLD, "x.content ~ :pattern"), lambda q: {"pattern": regex(q)}),
        "own cte": (cte, lambda q: {"pattern": literal_search(q), "accents": api.VIETNAMESE, "normalized": api.NORMALIZED}),
        "own": (own, lambda q: {"pattern": literal_search(q), "accents": api.VIETNAMESE, "normalized": api.NORMALIZED}),
        "own+patt": (own.replace(OLD, "x.content ~ :pattern"), lambda q: {"pattern": regex(q)}),
        "index": (sql.replace(OLD, FOLD + " LIKE :pattern ESCAPE '\\'"), lambda q: {"pattern": literal_search(q)}),
    }

    async def measure(title: str, names: list[str], who: str = "giang@example.test") -> None:
        async with factory() as db:
            me = (await db.execute(text("SELECT id FROM users WHERE email=:who"), {"who": who})).scalar()
            print("====", title, (await db.execute(text("SELECT count(*) FROM chat_messages"))).scalar(), "messages in all")
            for q in ("cuoc 321", "noi dung", "ke hoach", "so", "khong co dau"):
                found = {}
                for name in names:
                    way, params = ways[name]
                    took = []
                    for _ in range(7):
                        at = time.perf_counter()
                        rows = (await db.execute(text(way), {"user": me, "id": None, "limit": 31, **params(q)})).mappings().all()
                        took.append((time.perf_counter() - at) * 1000)
                    found[name] = [row["id"] for row in rows]
                    print(f"{q:14} {name:9} {median(took):8.1f} ms, {len(rows)} rows")
                assert len({tuple(one) for one in found.values()}) == 1, "they do not find the same"

    await measure("one busy person", ["as it is", "pattern", "own cte", "own", "own+patt"])
    async with factory() as db:
        for one in OTHERS.format(rooms=500).split(";\n"):
            await db.execute(text(one))
        await db.commit()
        await db.execute(text("ANALYZE"))
        await db.commit()
    await measure("and everyone else", ["as it is", "pattern", "own cte", "own", "own+patt"])
    await measure("someone in few chats", ["as it is", "own", "own+patt"], "mu200@example.test")
    await measure("someone in 500 more chats", ["as it is", "own", "own+patt"], "mu3@example.test")
    async with factory() as db:
        me = (await db.execute(text("SELECT id FROM users WHERE email='giang@example.test'"))).scalar()
        way, params = ways["own+patt"]
        print("\n".join(one[:150] for one in (await db.execute(text("EXPLAIN (ANALYZE, COSTS OFF) " + way), {"user": me, "id": None, "limit": 31, **params("cuoc 321")})).scalars().all()[:30]))
    async with factory() as db:
        at = time.perf_counter()
        await db.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
        await db.execute(text(f"CREATE INDEX chat_messages_content_idx ON chat_messages USING gin ({FOLD.replace('x.', '')} gin_trgm_ops) WHERE deleted_at IS NULL"))
        await db.commit()
        print(f"the index took {time.perf_counter() - at:.1f} s,", (await db.execute(text("SELECT pg_size_pretty(pg_relation_size('chat_messages_content_idx'))||' beside '||pg_size_pretty(pg_relation_size('chat_messages'))"))).scalar())
        await db.execute(text("ANALYZE chat_messages"))
        await db.commit()
    await measure("with the index", ["own", "own+patt", "index"])
    await engine.dispose()


asyncio.run(main())
