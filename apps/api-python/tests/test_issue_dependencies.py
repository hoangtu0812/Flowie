"""Timeline dependencies (DTD-2217): BLOCKS relations never form a loop, and a chain of dates moves
in one transaction or not at all.
VI: Phụ thuộc trên Timeline (DTD-2217): quan hệ BLOCKS không tạo vòng, và một chuỗi ngày dời trong
VI: một transaction hoặc không dời gì.
"""

import asyncio
import os

import pytest
from sqlalchemy import text

from app.core.errors import ApiError
from app.modules.work_items.contracts import CreateIssueInput
from app.modules.work_items.issue_relations import _add_issue_relation
from app.modules.work_items.issues import create_issue
from app.modules.work_items.issues_api import (
    RescheduleIssuesInput,
    RescheduleItem,
    reschedule_issues,
)
from tests.seeded_workspace import seeded_workspace


@pytest.mark.skipif(
    not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database not configured"
)
def test_dependencies_refuse_loops_and_move_together():
    asyncio.run(verify())


async def verify():
    async with seeded_workspace() as (factory, workspace, _member):
        async with factory() as db:
            seed, owner = await workspace(db)
            ws, team = seed["workspace_id"], seed["team_id"]
            await db.commit()

            async def new_issue(title):
                payload = CreateIssueInput(
                    workspaceId=ws, teamId=team, title=title, startDate="2026-12-01", targetDate="2026-12-03"
                )
                issue = (await create_issue(payload, owner, db))["data"]
                await db.commit()
                return issue

            a, b, c = [await new_issue(f"Task {name}") for name in ("A", "B", "C")]

            async def blocks(blocker, blocked):
                return await _add_issue_relation(db, blocked["id"], ws, blocker["id"], "BLOCKS", owner["id"])

            async def refused(blocker, blocked):
                with pytest.raises(ApiError) as caught:
                    await blocks(blocker, blocked)
                assert caught.value.status_code == 400
                await db.rollback()

            await blocks(a, b)
            await blocks(b, c)
            await refused(c, a)  # through the chain
            # Two issues hold one relation: turning it around replaces it, which is not a loop.
            # VI: Hai issue chỉ có một quan hệ: đảo chiều là thay nó, không phải vòng.
            await blocks(c, b)
            await blocks(b, c)

            async def dates():
                rows = await db.execute(
                    text("SELECT title,start_date::date::text,target_date::date::text,version FROM issues WHERE workspace_id=:w ORDER BY title"),
                    {"w": ws},
                )
                return {row[0]: (row[1], row[2], row[3]) for row in rows}

            before = await dates()

            def move(issue, version):
                return RescheduleItem(
                    id=issue["id"], startDate="2026-12-10", targetDate="2026-12-12", expectedVersion=version
                )

            # One stale version: nothing moves. VI: Một version cũ: không issue nào đổi.
            stale = RescheduleIssuesInput(
                workspaceId=ws, items=[move(b, before["Task B"][2]), move(c, before["Task C"][2] + 5)]
            )
            with pytest.raises(ApiError) as caught:
                await reschedule_issues(stale, owner, db)
            assert caught.value.status_code == 409
            assert await dates() == before

            fresh = RescheduleIssuesInput(
                workspaceId=ws, items=[move(b, before["Task B"][2]), move(c, before["Task C"][2])]
            )
            await reschedule_issues(fresh, owner, db)
            after = await dates()
            assert after["Task B"][:2] == after["Task C"][:2] == ("2026-12-10", "2026-12-12")
            assert after["Task A"] == before["Task A"]
