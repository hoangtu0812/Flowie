import asyncio
import json
import os
from datetime import timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.clock import utcnow
from app.core.config import _async_database_url
from app.core.identifiers import cuid
from app.modules.identity.auth import create_workspace_bootstrap
from app.modules.work_items.issue_search import search_page


@pytest.mark.skipif(
    not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database not configured"
)
def test_finished_issues_page_after_every_open_one():
    asyncio.run(verify())


async def verify():
    engine = create_async_engine(
        _async_database_url(os.environ["MCP_TEST_DATABASE_URL"])
    )
    try:
        async with async_sessionmaker(engine)() as db:
            now, user = utcnow(), cuid()
            await db.execute(
                text(
                    "INSERT INTO users(id,name,email,status,created_at,updated_at) VALUES (:id,'Finished owner',:email,'ACTIVE',:now,:now)"
                ),
                {"id": user, "email": cuid() + "@example.test", "now": now},
            )
            seed = await create_workspace_bootstrap(
                db,
                user_id=user,
                organization_name="Finished",
                workspace_name=cuid(),
                now=now,
            )
            workspace, team = seed["workspace_id"], seed["team_id"]
            statuses = dict(
                (
                    await db.execute(
                        text(
                            "SELECT name,id FROM issue_statuses WHERE workspace_id=:w"
                        ),
                        {"w": workspace},
                    )
                ).all()
            )
            # Newest first: the finished issues are the newest, so created order alone puts them first.
            # VI: Issue đã xong là issue mới nhất, nên nếu chỉ xếp theo ngày tạo thì chúng đứng đầu.
            names = [
                "Done",
                "Canceled",
                "Shipped",
                "Duplicate",
                "Todo",
                "Blocked",
                "Backlog",
                "Triage",
            ]
            for number, name in enumerate(names, 1):
                await db.execute(
                    text("""INSERT INTO issues(id,workspace_id,team_id,status_id,identifier,number,title,creator_id,manual_order,created_at,updated_at)
                    VALUES (:id,:w,:t,:s,:identifier,:number,:title,:u,:rank,:at,:at)"""),
                    {
                        "id": cuid(),
                        "w": workspace,
                        "t": team,
                        "s": statuses[name],
                        "identifier": f"FIN-{number}",
                        "number": number,
                        "rank": number,
                        "title": name,
                        "u": user,
                        "at": now - timedelta(minutes=number),
                    },
                )

            async def pages(limit, **options):
                titles, cursor = [], None
                while True:
                    page = await search_page(
                        db,
                        workspace,
                        user,
                        "secret",
                        {**options, "limit": limit, "cursor": cursor},
                    )
                    titles += [row["title"] for row in page["data"]]
                    cursor = page["meta"]["nextCursor"]
                    if not cursor:
                        return titles, page["meta"]

            by_title = json.dumps([{"key": "title", "direction": "asc"}])
            open_names, closed = names[4:], names[:4]
            for options, expected in [
                ({}, open_names + closed),
                ({"ordering": "manual"}, open_names + closed),
                ({"sort": by_title}, sorted(open_names) + sorted(closed)),
            ]:
                # Every page size crosses the open/finished boundary at a different row.
                # VI: Mỗi cỡ trang cắt ranh giới chưa xong/đã xong ở một dòng khác nhau.
                for limit in (1, 3, 4, 5, 100):
                    titles, meta = await pages(limit, finished="last", **options)
                    assert titles == expected, (options, limit)
                    assert meta["total"] == 8
                    assert meta["statusTotals"] == {statuses[n]: 1 for n in names}

            titles, meta = await pages(3, finished="hide")
            assert titles == open_names
            assert meta["total"] == 4 and statuses["Done"] not in meta["statusTotals"]

            # Without the option nothing changes for the other callers.
            # VI: Không gửi tham số thì các nơi gọi khác giữ nguyên.
            titles, meta = await pages(3)
            assert titles == names and "statusTotals" not in meta
    finally:
        await engine.dispose()
