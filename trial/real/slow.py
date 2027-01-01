# What a search costs inside the database, for the person who has 20,000 messages. VI: Một lần tìm tốn gì trong database, với người có 20.000 tin.
import asyncio

from sqlalchemy import text

from app.core.config import Settings
from app.db.session import create_session_factory
from app.modules.chat import api, queries


async def main() -> None:
    factory, engine = create_session_factory(Settings.from_environment())
    async with factory() as db:
        me = (await db.execute(text("SELECT id FROM users WHERE email='giang@example.test'"))).scalar()
        match = {"pattern": "%cuoc 321%", "accents": api.VIETNAMESE, "normalized": api.NORMALIZED}
        for name, sql, more in (("messages", str(queries.SEARCH_SELECT_CHAT_MESSAGES), {"id": None, "limit": 31}), ("chats", str(queries.conversations_select_chat_conversations_sql(queries.MATCHING)), {})):
            rows = (await db.execute(text("EXPLAIN (ANALYZE, COSTS OFF) " + sql), {"user": me, **match, **more})).scalars().all()
            print("----", name, "\n" + "\n".join(one[:170] for one in rows if "never executed" not in one))
    await engine.dispose()


asyncio.run(main())
