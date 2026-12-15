import asyncio
import os

import pytest
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.clock import utcnow
from app.core.config import _async_database_url
from app.core.errors import ApiError
from app.core.identifiers import cuid
from app.modules.identity.auth import create_workspace_bootstrap
from app.modules.work_items.contracts import CreateIssueInput, UpdateIssueInput
from app.modules.work_items.issues import create_issue, update_issue
from app.modules.work_items.issues_api import (
    archive_issue,
    get_issue,
    list_sub_issues,
    lookup_issue,
)


@pytest.mark.skipif(
    not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database not configured"
)
def test_issue_parent_can_be_set_moved_and_removed_without_cycles():
    asyncio.run(verify_issue_parenting())


async def verify_issue_parenting():
    engine = create_async_engine(_async_database_url(os.environ["MCP_TEST_DATABASE_URL"]))
    factory = async_sessionmaker(engine, expire_on_commit=False)
    now = utcnow()
    owner = {"id": cuid(), "name": "Owner"}
    outsider = {"id": cuid(), "name": "Workspace member outside the team"}
    async with factory() as db:
        for user in (owner, outsider):
            await db.execute(
                text("""INSERT INTO users(id,name,email,status,created_at,updated_at)
                        VALUES (:id,:name,:email,'ACTIVE',:now,:now)"""),
                {**user, "email": cuid() + "@example.test", "now": now},
            )
        seed = await create_workspace_bootstrap(
            db, user_id=owner["id"], organization_name="Parenting",
            workspace_name=cuid(), now=now,
        )
        workspace, team = seed["workspace_id"], seed["team_id"]
        other_team = cuid()
        await db.execute(
            text("""INSERT INTO workspace_members(id,workspace_id,user_id,role,status,created_at,updated_at)
                    VALUES (:id,:workspace,:user,'MEMBER','ACTIVE',:now,:now)"""),
            {"id": cuid(), "workspace": workspace, "user": outsider["id"], "now": now},
        )
        await db.execute(
            text("""INSERT INTO teams (id,workspace_id,name,identifier,created_at,updated_at)
                    VALUES (:id,:workspace,'Other','OTHER',:now,:now)"""),
            {"id": other_team, "workspace": workspace, "now": now},
        )
        await db.execute(
            text("INSERT INTO team_members(team_id,user_id,created_at) VALUES (:team,:user,:now)"),
            {"team": other_team, "user": owner["id"], "now": now},
        )

        async def new_issue(title, team_id=team, parent=None):
            return (await create_issue(
                CreateIssueInput(workspaceId=workspace, teamId=team_id, title=title,
                                 parentIssueId=parent),
                owner, db,
            ))["data"]

        async def set_parent(issue, parent, user=owner, session=db):
            return (await update_issue(
                issue["id"], UpdateIssueInput(parentIssueId=parent), workspace, user, session
            ))["data"]

        async def parent_of(issue, session=db):
            return (await session.execute(
                text("SELECT parent_issue_id FROM issues WHERE id=:id"), {"id": issue["id"]}
            )).scalar_one()

        async def children(issue):
            return [row["id"] for row in (await list_sub_issues(issue["id"], workspace, owner, db))["data"]]

        async def rejected(status, issue, parent, user=owner):
            with pytest.raises(ApiError) as error:
                await set_parent(issue, parent, user)
            assert error.value.status_code == status
            return error.value

        try:
            a, b, d = await new_issue("Task A"), await new_issue("Task B"), await new_issue("Task D")
            c = await new_issue("Task C", parent=b["id"])
            other = await new_issue("Other team", team_id=other_team)
            archived = await new_issue("Archived")
            await db.execute(
                text("UPDATE issues SET archived_at=:now WHERE id=:id"),
                {"now": now, "id": archived["id"]},
            )

            # Attach an existing issue: A → B → C, and the row reports its parent.
            attached = await set_parent(b, a["id"])
            assert attached["parent"] == {"id": a["id"], "identifier": a["identifier"], "title": "Task A"}
            assert await children(a) == [b["id"]] and await children(b) == [c["id"]]

            # The issue page lookup carries the parent chain, top-level issue first.
            async def ancestors(issue):
                found = (await lookup_issue(issue["identifier"], workspace, owner, db))["data"]
                return [item["identifier"] for item in found["ancestors"]]

            assert await ancestors(c) == [a["identifier"], b["identifier"]]
            assert await ancestors(a) == []

            # Moving B keeps its subtree and updates both parents' lists.
            await set_parent(b, d["id"])
            assert await children(a) == [] and await children(d) == [b["id"]]
            assert await parent_of(c) == b["id"]
            change = (await db.execute(
                text("""SELECT data->'changes' FROM activities WHERE issue_id=:id
                        AND type='issue.updated' ORDER BY created_at DESC LIMIT 1"""),
                {"id": b["id"]},
            )).scalar_one()
            assert {"field": "Parent", "change": f"{a['identifier']} → {d['identifier']}"} in change

            # Rejections leave the hierarchy untouched.
            assert "own parent" in (await rejected(400, a, a["id"])).message
            assert "own sub-issue" in (await rejected(400, d, c["id"])).message
            for parent in (other["id"], archived["id"], "missing-issue"):
                await rejected(404, b, parent)
            await rejected(404, b, a["id"], user=outsider)
            assert await parent_of(b) == d["id"] and await parent_of(d) is None

            # Removing the parent makes B a root issue that keeps C.
            removed = await set_parent(b, None)
            assert removed["parent"] is None and await parent_of(c) == b["id"]
            await db.commit()

            # The trigger guards writes that bypass the API.
            with pytest.raises(DBAPIError):
                await db.execute(
                    text("UPDATE issues SET parent_issue_id=:c WHERE id=:b"),
                    {"c": c["id"], "b": b["id"]},
                )
            await db.rollback()

            # Two concurrent opposite moves: the second waits for the first and is rejected.
            p, q = await new_issue("Task P"), await new_issue("Task Q")
            await db.commit()
            async with factory() as first, factory() as second:
                await set_parent(p, q["id"], session=first)
                racing = asyncio.create_task(set_parent(q, p["id"], session=second))
                await asyncio.sleep(0.5)
                assert not racing.done()
                await first.commit()
                with pytest.raises(ApiError) as error:
                    await racing
                assert error.value.status_code == 400
                await second.rollback()
            assert await parent_of(p) == q["id"] and await parent_of(q) is None

            # The descendant tree spans every level; counts and archive follow the hierarchy.
            goal = await new_issue("Goal")
            step = await new_issue("Step", parent=goal["id"])
            leaf = await new_issue("Leaf", parent=step["id"])
            await new_issue("Leaf 2", parent=step["id"])
            tree = (await list_sub_issues(goal["id"], workspace, owner, db, descendants=True))["data"]
            assert len(tree) == 3 and step["id"] in {row["id"] for row in tree}
            assert {row["parentIssueId"] for row in tree} == {goal["id"], step["id"]}
            assert await children(goal) == [step["id"]]
            counted = (await get_issue(step["id"], workspace, owner, db))["data"]
            assert (counted["subIssueCount"], counted["completedSubIssueCount"]) == (2, 0)

            # Timeline drags send the read version: it saves and bumps once, then the stale
            # version is refused without writing; the tree row carries the new dates and version.
            dated = (await update_issue(leaf["id"], UpdateIssueInput(
                startDate="2026-11-02", targetDate="2026-11-05", expectedVersion=leaf["version"]
            ), workspace, owner, db))["data"]
            assert dated["version"] == leaf["version"] + 1
            with pytest.raises(ApiError) as error:
                await update_issue(leaf["id"], UpdateIssueInput(
                    targetDate="2026-11-09", expectedVersion=leaf["version"]
                ), workspace, owner, db)
            assert error.value.status_code == 409
            row = next(item for item in (await list_sub_issues(step["id"], workspace, owner, db))["data"]
                       if item["id"] == leaf["id"])
            assert (str(row["startDate"])[:10], str(row["targetDate"])[:10], row["version"]) == (
                "2026-11-02", "2026-11-05", dated["version"])

            # The sub-issue sort rule is stored on the parent and only takes known values.
            assert goal["subIssueSort"] == "identifier-asc"
            saved = (await update_issue(
                goal["id"], UpdateIssueInput(subIssueSort="status-desc"), workspace, owner, db
            ))["data"]
            assert saved["subIssueSort"] == "status-desc"
            with pytest.raises(ValidationError):
                UpdateIssueInput(subIssueSort="newest")
            await db.commit()

            # Archiving without the flag keeps children; an archived leaf drops out of the tree.
            await archive_issue(leaf["id"], workspace, owner, db)
            remaining = await children(step)
            assert len(remaining) == 1
            archived_ids = (await archive_issue(
                goal["id"], workspace, owner, db, includeSubIssues=True
            ))["data"]["archivedIds"]
            assert archived_ids == [goal["id"], step["id"], remaining[0]]
            active = (await db.execute(
                text("SELECT count(*) FROM issues WHERE id = ANY(CAST(:ids AS text[])) AND archived_at IS NULL"),
                {"ids": archived_ids},
            )).scalar_one()
            assert active == 0
        finally:
            await db.rollback()
            await db.execute(text("DELETE FROM workspaces WHERE id=:id"), {"id": workspace})
            await db.execute(
                text("DELETE FROM organizations WHERE id=:id"), {"id": seed["organization_id"]}
            )
            await db.execute(
                text("DELETE FROM users WHERE id = ANY(CAST(:ids AS text[]))"),
                {"ids": [owner["id"], outsider["id"]]},
            )
            await db.commit()
            await engine.dispose()
