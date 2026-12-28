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

            # Totals of a grouping cover every page, not the loaded one; an issue with two sub
            # projects counts in both and once in the group around them.
            # VI: Tổng theo nhóm tính trên mọi trang, không chỉ trang đã tải; issue có hai sub project
            # VI: được đếm ở cả hai, và một lần trong nhóm chứa chúng.
            project, labels = cuid(), sorted([cuid(), cuid()])
            await db.execute(
                text("INSERT INTO projects(id,workspace_id,team_id,name,identifier,created_at,updated_at) VALUES (:id,:w,:t,'P','PRJ',:now,:now)"),
                {"id": project, "w": workspace, "t": team, "now": now},
            )
            for label in labels:
                await db.execute(
                    text("INSERT INTO sub_project_labels(id,project_id,name,color,created_at,updated_at) VALUES (:id,:p,:id,'#000000',:now,:now)"),
                    {"id": label, "p": project, "now": now},
                )
                await db.execute(
                    text("INSERT INTO issue_sub_project_labels(issue_id,label_id) SELECT id,:l FROM issues WHERE workspace_id=:w AND title='Todo'"),
                    {"l": label, "w": workspace},
                )
            await db.execute(
                text("UPDATE issues SET assignee_id=:u,priority='HIGH',project_id=:p WHERE workspace_id=:w AND title IN ('Todo','Done')"),
                {"u": user, "p": project, "w": workspace},
            )

            async def counts(group, sub=None):
                page = await search_page(
                    db, workspace, user, "secret", {"limit": 1, "group": group, "subGroup": sub}
                )
                return {
                    (row["id"], row["subId"]): row["count"]
                    for row in page["meta"]["groupTotals"]
                }

            assert await counts("none") == {("all", None): 8}
            assert await counts("status") == {(statuses[n], None): 1 for n in names}
            assert await counts("priority") == {("high", None): 2, ("no-priority", None): 6}
            assert await counts("milestone") == {("no-milestone", None): 8}
            assert await counts("project") == {(project, None): 2, ("", None): 6}
            by_label = {(label, None): 1 for label in labels} | {("no-sub-project", None): 7}
            assert await counts("subProject") == by_label
            assert await counts("assignee", "subProject") == {
                (user, None): 2,
                ("unassigned", None): 6,
                **{(user, label): 1 for label in labels},
                (user, "no-sub-project"): 1,
                ("unassigned", "no-sub-project"): 6,
            }

            # Without the option nothing changes for the other callers.
            # VI: Không gửi tham số thì các nơi gọi khác giữ nguyên.
            titles, meta = await pages(3)
            assert titles == names and not {"statusTotals", "groupTotals"} & meta.keys()
    finally:
        await engine.dispose()
