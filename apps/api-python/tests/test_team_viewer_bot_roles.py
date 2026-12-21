"""Team VIEWER, GUEST and BOT roles (DTD-918, DTD-1832): VIEWER reads and comments but never
writes or gets assigned; GUEST also reads and comments, is refused content writes even when
assigned, and can be assigned when picked explicitly; BOT writes like a member and is flagged in
activity.
VI: Vai trò team VIEWER, GUEST và BOT (DTD-918, DTD-1832): VIEWER đọc và comment nhưng không bao
VI: giờ ghi hay được giao việc; GUEST cũng đọc và comment, bị chặn ghi nội dung kể cả khi được
VI: giao, và giao được khi chọn đích danh; BOT ghi như member và được đánh dấu trong activity.
"""

import asyncio
import os

import pytest
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.clock import utcnow
from app.core.config import _async_database_url
from app.core.errors import ApiError
from app.core.identifiers import cuid
from app.modules.identity.auth import create_workspace_bootstrap
from app.modules.teams.api import TeamMemberRoleInput, update_member
from app.modules.work_items.collaboration_feed import activity_page
from app.modules.work_items.comments import create_comment
from app.modules.work_items.contracts import (
    CreateCommentInput,
    CreateDocumentInput,
    CreateIssueInput,
    UpdateIssueInput,
)
from app.modules.work_items.documents import create_document
from app.modules.work_items.issues import create_issue, update_issue
from app.modules.work_items.issues_api import archive_issue, issue_options
from tests.document_review_support import add_member


@pytest.mark.skipif(
    not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database not configured"
)
def test_team_viewer_reads_only_and_bot_writes_with_badge():
    asyncio.run(verify_roles())


async def expect_error(status, call):
    with pytest.raises(ApiError) as caught:
        await call
    assert caught.value.status_code == status, caught.value
    return caught.value


async def verify_roles():
    engine = create_async_engine(
        _async_database_url(os.environ["MCP_TEST_DATABASE_URL"])
    )
    try:
        async with async_sessionmaker(engine)() as db:
            now, owner = utcnow(), {"id": cuid(), "name": "Owner"}
            await db.execute(
                text(
                    "INSERT INTO users(id,name,email,status,created_at,updated_at) VALUES (:id,:name,:email,'ACTIVE',:now,:now)"
                ),
                {**owner, "email": cuid() + "@example.test", "now": now},
            )
            seed = await create_workspace_bootstrap(
                db,
                user_id=owner["id"],
                organization_name="Roles",
                workspace_name=cuid(),
                now=now,
            )
            workspace, team = seed["workspace_id"], seed["team_id"]
            member = await add_member(db, workspace, team, name="Member")
            viewer = await add_member(db, workspace, team, name="Leader")
            guest = await add_member(db, workspace, team, name="Guest")
            bot = await add_member(db, workspace, team, name="Agent")
            await db.commit()

            # Roles change through the team members API; unknown roles are rejected by the contract.
            # VI: Vai trò đổi qua API thành viên team; vai trò lạ bị contract từ chối.
            for person, role in [(viewer, "VIEWER"), (guest, "GUEST"), (bot, "BOT")]:
                changed = await update_member(
                    team, person["id"], TeamMemberRoleInput(role=role), workspace, owner, db
                )
                assert changed["data"]["role"] == role
            with pytest.raises(ValidationError):
                TeamMemberRoleInput(role="CONTRACTOR")

            issue = (
                await create_issue(
                    CreateIssueInput(workspaceId=workspace, teamId=team, title="Owned issue"),
                    member,
                    db,
                )
            )["data"]
            await db.commit()

            # VIEWER: no create, update or archive. VI: VIEWER: không tạo, sửa hay archive.
            error = await expect_error(
                403,
                create_issue(
                    CreateIssueInput(workspaceId=workspace, teamId=team, title="Viewer issue"),
                    viewer,
                    db,
                ),
            )
            assert error.message == "Your role in this team is view-only."
            await db.rollback()
            await expect_error(
                403,
                update_issue(issue["id"], UpdateIssueInput(title="Renamed"), workspace, viewer, db),
            )
            await db.rollback()
            await expect_error(403, archive_issue(issue["id"], workspace, viewer, db, False))
            await db.rollback()
            await expect_error(
                403,
                create_document(
                    CreateDocumentInput(workspaceId=workspace, teamId=team, title="Viewer doc"),
                    viewer,
                    db,
                ),
            )
            await db.rollback()

            # GUEST has the same read-only limits as VIEWER: no create, update, archive or
            # document write, but comments stay open.
            # VI: GUEST có giới hạn chỉ xem như VIEWER: không tạo, sửa, archive hay ghi tài liệu,
            # VI: nhưng comment vẫn được.
            guest_error = await expect_error(
                403,
                create_issue(
                    CreateIssueInput(workspaceId=workspace, teamId=team, title="Guest issue"),
                    guest,
                    db,
                ),
            )
            assert guest_error.message == "Your role in this team is view-only."
            await db.rollback()
            await expect_error(
                403,
                update_issue(issue["id"], UpdateIssueInput(title="Guest rename"), workspace, guest, db),
            )
            await db.rollback()
            await expect_error(403, archive_issue(issue["id"], workspace, guest, db, False))
            await db.rollback()
            await expect_error(
                403,
                create_document(
                    CreateDocumentInput(workspaceId=workspace, teamId=team, title="Guest doc"),
                    guest,
                    db,
                ),
            )
            await db.rollback()

            # VIEWER and GUEST may still comment. VI: VIEWER và GUEST vẫn comment được.
            comment = await create_comment(
                CreateCommentInput(workspaceId=workspace, issueId=issue["id"], content="Seen"),
                viewer,
                db,
            )
            assert comment["data"]["content"] == "Seen"
            guest_comment = await create_comment(
                CreateCommentInput(workspaceId=workspace, issueId=issue["id"], content="Guest seen"),
                guest,
                db,
            )
            assert guest_comment["data"]["content"] == "Guest seen"
            await db.commit()

            # GUEST can be assigned explicitly and stays unable to edit that issue afterwards.
            # VI: GUEST gán đích danh được và sau đó vẫn không sửa được issue đó.
            assigned = await update_issue(
                issue["id"], UpdateIssueInput(assigneeId=guest["id"]), workspace, member, db
            )
            assert assigned["data"]["assignee"]["id"] == guest["id"]
            await db.commit()
            await expect_error(
                403,
                update_issue(
                    issue["id"], UpdateIssueInput(title="Guest edit"), workspace, guest, db
                ),
            )
            await db.rollback()
            guest_created = await create_issue(
                CreateIssueInput(
                    workspaceId=workspace, teamId=team, title="Assigned guest", assigneeId=guest["id"]
                ),
                member,
                db,
            )
            assert guest_created["data"]["assignee"]["id"] == guest["id"]
            await db.commit()

            # VIEWER cannot be assigned; BOT can. VI: Không giao được cho VIEWER; giao được cho BOT.
            await expect_error(
                400,
                update_issue(
                    issue["id"], UpdateIssueInput(assigneeId=viewer["id"]), workspace, member, db
                ),
            )
            await db.rollback()
            await expect_error(
                400,
                create_issue(
                    CreateIssueInput(
                        workspaceId=workspace, teamId=team, title="Assigned", assigneeId=viewer["id"]
                    ),
                    member,
                    db,
                ),
            )
            await db.rollback()

            # BOT writes like a member and is flagged as the actor in activity.
            # VI: BOT ghi như member và được đánh dấu là người thực hiện trong activity.
            bot_issue = (
                await create_issue(
                    CreateIssueInput(
                        workspaceId=workspace, teamId=team, title="Bot issue", assigneeId=bot["id"]
                    ),
                    bot,
                    db,
                )
            )["data"]
            await update_issue(bot_issue["id"], UpdateIssueInput(title="Bot renamed"), workspace, bot, db)
            await db.commit()
            feed = await activity_page(db, workspace, owner["id"], "test-secret", issue_id=bot_issue["id"])
            actors = [item["actor"] for item in feed["data"] if item["actor"]]
            assert actors and all(actor["isBot"] for actor in actors if actor["id"] == bot["id"])
            member_feed = await activity_page(db, workspace, owner["id"], "test-secret", issue_id=issue["id"])
            assert all(
                not item["actor"]["isBot"] for item in member_feed["data"] if item["actor"]
            )

            # Options carry each person's team roles so pickers can hide VIEWERs and mark BOTs.
            # VI: Options mang vai trò team của từng người để picker ẩn VIEWER và đánh dấu BOT.
            options = await issue_options(workspace, team, owner, db, False)
            roles = {person["id"]: person["teamRoles"] for person in options["data"]["members"]}
            assert roles[viewer["id"]] == {team: "VIEWER"}
            assert roles[guest["id"]] == {team: "GUEST"}
            assert roles[bot["id"]] == {team: "BOT"}
            assert roles[owner["id"]] == {team: "LEAD"}
    finally:
        await engine.dispose()
