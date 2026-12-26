import asyncio
import json
import os
from datetime import datetime, timedelta
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.clock import utcnow
from app.core.config import _async_database_url
from app.core.errors import ApiError
from app.core.identifiers import cuid
from app.modules.agent.ask import asker_principal, run_tool
from app.modules.agent.insights import _deadline_insight, _overdue_issue_insight
from app.modules.identity.auth import create_workspace_bootstrap
from app.modules.reporting.contracts import WorkflowReport
from app.modules.reporting.dashboard import dashboard_report
from app.modules.reporting.repository import workflow_report, workload_page
from app.modules.teams.insights_api import team_workload
from app.modules.work_items.issue_search import filter_sql, search_page


def query(column, kind, operator, *values):
    return {"columnId": column, "type": kind, "operator": operator, "values": values}


@pytest.mark.parametrize(
    "item",
    [
        query("due", "option", "is", "someday"),
        query("due", "option", "include", "today"),
        query("dueDate", "date", "is", "tomorrow"),
        query("dueDate", "date", "include", "2026-12-23"),
        query("dueDate", "date", "is between", *["2026-12-23"] * 3),
        query("dueDate", "option", "is", "2026-12-23"),
    ],
)
def test_unknown_due_filters_are_refused(item):
    with pytest.raises(ApiError):
        filter_sql(json.dumps([item]))


@pytest.mark.skipif(
    not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database not configured"
)
def test_due_date_and_people_filters():
    asyncio.run(verify())


async def verify():
    engine = create_async_engine(
        _async_database_url(os.environ["MCP_TEST_DATABASE_URL"])
    )
    try:
        async with async_sessionmaker(engine)() as db:
            now, user, other = utcnow(), cuid(), cuid()
            for person in (user, other):
                await db.execute(
                    text(
                        "INSERT INTO users(id,name,email,status,created_at,updated_at) VALUES (:id,'Due owner',:email,'ACTIVE',:now,:now)"
                    ),
                    {"id": person, "email": cuid() + "@example.test", "now": now},
                )
            seed = await create_workspace_bootstrap(
                db,
                user_id=user,
                organization_name="Due",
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
            number = 0

            async def add(title, due, status="Todo", creator=user, reporter=None):
                nonlocal number
                number += 1
                await db.execute(
                    text("""INSERT INTO issues(id,workspace_id,team_id,status_id,identifier,number,title,creator_id,reporter_id,due_date,manual_order,created_at,updated_at)
                    VALUES (:id,:w,:t,:s,:identifier,:number,:title,:u,:r,:due,:rank,:at,:at)"""),
                    {
                        "id": cuid(),
                        "w": workspace,
                        "t": team,
                        "s": statuses[status],
                        "identifier": f"DUE-{number}",
                        "number": number,
                        "rank": number,
                        "title": title,
                        "u": creator,
                        "r": reporter,
                        "due": due and datetime.combine(due, datetime.min.time()),
                        "at": now,
                    },
                )

            async def found(*filters, **options):
                page = await search_page(
                    db,
                    workspace,
                    user,
                    "secret",
                    {"filters": json.dumps(filters), "limit": 100, **options},
                )
                titles = {row["title"] for row in page["data"]}
                assert page["meta"]["total"] >= len(titles)
                return titles

            async def due(operator, *values):
                return await found(query("due", "option", operator, *values))

            def today_in(zone):
                return datetime.now(ZoneInfo(zone)).date()

            day, today = timedelta(days=1), today_in("Asia/Ho_Chi_Minh")
            await add("yesterday", today - day)
            await add("yesterday done", today - day, "Done")
            await add("yesterday canceled", today - day, "Canceled")
            await add("today", today)
            await add("tomorrow", today + day)
            await add("far", today + 30 * day)
            await add("no due", None)
            everything = {
                "yesterday",
                "yesterday done",
                "yesterday canceled",
                "today",
                "tomorrow",
                "far",
                "no due",
            }

            assert await due("is", "overdue") == {"yesterday"}
            assert await due("is", "today") == {"today"}
            assert await due("is", "none") == {"no due"}
            assert await due("is any of", "overdue", "none") == {"yesterday", "no due"}
            assert await due("is not", "overdue") == everything - {"yesterday"}
            assert await due("is none of", "today", "none") == everything - {
                "today",
                "no due",
            }

            # The week starts on the day the account chose. VI: Tuần bắt đầu từ ngày tài khoản đã chọn.
            async def prefer(**values):
                await db.execute(
                    text("""INSERT INTO user_ui_preferences(user_id,preferences,updated_at) VALUES (:u,CAST(:p AS jsonb),:at)
                    ON CONFLICT (user_id) DO UPDATE SET preferences=EXCLUDED.preferences"""),
                    {"u": user, "p": json.dumps(values), "at": now},
                )

            # JavaScript weekday (Sunday=0), the numbering of weekStart.
            # VI: Thứ theo JavaScript (Chủ nhật=0), cách đánh số của weekStart.
            for start in (0, 1, 6):
                await prefer(weekStart=start)
                first = today - (today.isoweekday() % 7 - start) % 7 * day
                week = {
                    title
                    for title, date in {
                        "yesterday": today - day,
                        "yesterday done": today - day,
                        "yesterday canceled": today - day,
                        "today": today,
                        "tomorrow": today + day,
                    }.items()
                    if first <= date <= first + 6 * day
                }
                assert await due("is", "this-week") == week

            # These two zones are 25 hours apart, so they are never on the same day.
            # VI: Hai múi giờ này cách nhau 25 giờ nên không bao giờ cùng một ngày.
            for zone in ("Pacific/Kiritimati", "Pacific/Pago_Pago"):
                await add(zone, today_in(zone))

            # Dashboard, reports, the team's workload and the Agent count what the filter finds.
            # VI: Dashboard, báo cáo, khối lượng của team và Agent đếm đúng số bộ lọc tìm ra.
            async def overdue_counts():
                await db.execute(
                    text("UPDATE issues SET assignee_id=:u WHERE workspace_id=:w"),
                    {"u": user, "w": workspace},
                )
                person = {"id": user, "name": "Due owner"}
                report = WorkflowReport(fromDate=today, toDate=today)
                insight = await _deadline_insight(db, workspace, user)
                found_by_mcp = json.loads(
                    await run_tool(
                        db,
                        SimpleNamespace(mcp_tool_timeout_seconds=15, auth_jwt_secret="secret"),
                        asker_principal(workspace, person),
                        (),
                        "search_issues",
                        {"overdue": True, "limit": 50},
                    )
                )
                return {
                    "filter": len(await due("is", "overdue")),
                    "report": (await workflow_report(db, workspace, person, report))["data"]["summary"]["overdue"],
                    "dashboard": (await dashboard_report(db, workspace, person, report))["data"]["summary"]["overdue"],
                    "report workload": sum(
                        row["overdue"]
                        for row in (await workload_page(db, workspace, person, report, "secret"))["data"]
                    ),
                    "team workload": sum(
                        row["overdueCount"]
                        for row in (await team_workload(team, workspace, person, db))["data"]["members"]
                    ),
                    "agent overdue": (await _overdue_issue_insight(db, workspace, user))["data"]["total"],
                    "agent deadlines": insight["data"]["overdue"],
                    "MCP search": len(found_by_mcp["items"]),
                }

            for zone in (None, "Pacific/Kiritimati", "Pacific/Pago_Pago"):
                await prefer(timezone=zone)
                counts = await overdue_counts()
                assert set(counts.values()) == {counts["filter"]}, (zone, counts)

            await prefer(timezone="Pacific/Kiritimati")
            assert "Pacific/Kiritimati" in await due("is", "today")
            assert "Pacific/Pago_Pago" in await due("is", "overdue")
            await prefer(timezone="Pacific/Pago_Pago")
            assert "Pacific/Pago_Pago" in await due("is", "today")
            await db.execute(text("DELETE FROM issues WHERE title LIKE 'Pacific/%'"))
            await prefer()

            async def between(operator, *days):
                return await found(
                    query("dueDate", "date", operator, *[str(value) for value in days])
                )

            late = {"yesterday", "yesterday done", "yesterday canceled"}
            soon = {"today", "tomorrow"}
            assert await between("is", today) == {"today"}
            assert await between("is not", today) == everything - {"today"}
            assert await between("is between", today, today + day) == soon
            assert await between("is between", today + day, today) == soon
            assert await between("is not between", today, today + day) == (
                everything - soon
            )
            assert await between("is before", today) == late
            assert await between("is on or before", today) == late | {"today"}
            assert await between("is after", today) == {"tomorrow", "far"}
            assert await between("is on or after", today) == soon | {"far"}

            # Without a reporter the creator counts as one. VI: Không có reporter thì người tạo được tính là reporter.
            await add("by other", None, creator=other)
            await add("for other", None, reporter=other)
            assert await found(query("creator", "option", "is", other)) == {"by other"}
            assert await found(query("reporter", "option", "is", other)) == {
                "by other",
                "for other",
            }
            assert await found(
                query("reporter", "option", "is", user),
                query("due", "option", "is", "overdue"),
            ) == {"yesterday"}

            # Overdue issues older than a full page of newer ones are still found.
            # VI: Issue quá hạn cũ hơn cả một trang issue mới vẫn được tìm thấy.
            for index in range(105):
                await add(f"filler {index}", None)
            assert await due("is", "overdue") == {"yesterday"}
    finally:
        await engine.dispose()
