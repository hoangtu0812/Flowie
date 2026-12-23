"""Deleting a project (DTD-1905): only an empty one, and only by the owner of a personal workspace.
VI: Xoá dự án (DTD-1905): chỉ dự án trống, và chỉ chủ của workspace cá nhân.
"""

import asyncio
import os

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.clock import utcnow
from app.core.config import _async_database_url
from app.core.errors import ApiError
from app.core.identifiers import cuid
from app.modules.identity.auth import create_workspace_bootstrap
from app.modules.portfolio.projects_api import delete_project, get_project
from tests.document_review_support import add_member


@pytest.mark.skipif(not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database not configured")
def test_only_an_empty_project_of_a_personal_workspace_is_deleted():
    asyncio.run(verify_delete())


async def verify_delete():
    engine = create_async_engine(_async_database_url(os.environ["MCP_TEST_DATABASE_URL"]))
    try:
        async with async_sessionmaker(engine)() as db:
            now, owner = utcnow(), {"id": cuid(), "name": "Owner"}

            async def run(sql, **values):
                return await db.execute(text(sql), {"now": now, "workspace": workspace, "project": project, "user": owner["id"], **values})

            workspace = project = None
            await run("INSERT INTO users(id,name,email,status,created_at,updated_at) VALUES (:user,'Owner',:email,'ACTIVE',:now,:now)", email=cuid() + "@example.test")
            seed = await create_workspace_bootstrap(db, user_id=owner["id"], organization_name="Delete", workspace_name=cuid(), now=now)
            workspace, team = seed["workspace_id"], seed["team_id"]
            project, other = cuid(), cuid()
            for identifier in (project, other):
                await run("INSERT INTO projects(id,workspace_id,team_id,name,identifier,created_at,updated_at) VALUES (:id,:workspace,:team,'Old project',:id,:now,:now)", id=identifier, team=team)
            await db.commit()

            async def refused(status, match, user=owner):
                with pytest.raises(ApiError, match=match) as caught:
                    await delete_project(project, workspace, user, db)
                assert caught.value.status_code == status
                await db.rollback()

            async def can_delete(user=owner):
                return (await get_project(project, workspace, user, db))["data"]["canDelete"]

            assert await can_delete()
            await refused(403, "access to this workspace", {"id": cuid()})

            # A second membership makes it a group workspace, an invitation not yet accepted included.
            # VI: Thêm một membership là thành workspace nhóm, kể cả lời mời chưa nhận.
            member = await add_member(db, workspace, team, role="ADMIN")
            await db.commit()
            assert not await can_delete()
            await refused(403, "personal workspace")
            await refused(403, "personal workspace", member)
            await run("UPDATE workspace_members SET status='INVITED' WHERE workspace_id=:workspace AND user_id=:member", member=member["id"])
            await db.commit()
            await refused(403, "personal workspace")
            await run("DELETE FROM team_members WHERE user_id=:member", member=member["id"])
            await run("DELETE FROM workspace_members WHERE workspace_id=:workspace AND user_id=:member", member=member["id"])
            await db.commit()

            # Content of every kind stops it, archived or not. VI: Mọi loại nội dung đều chặn, đã lưu trữ hay chưa.
            status = (await run("SELECT id FROM issue_statuses WHERE workspace_id=:workspace LIMIT 1")).scalar_one()
            await run("INSERT INTO issues(id,workspace_id,team_id,project_id,status_id,identifier,number,title,creator_id,archived_at,created_at,updated_at) VALUES (:id,:workspace,:team,:project,:status,'DEL-1',1,'Archived',:user,:now,:now,:now)", id=cuid(), team=team, status=status)
            folder, linked, filed, repository = cuid(), cuid(), cuid(), cuid()
            await run("INSERT INTO document_folders(id,workspace_id,team_id,project_id,name,created_at,updated_at) VALUES (:id,:workspace,:team,:project,'Old project',:now,:now)", id=folder, team=team)
            for document, place in ((linked, None), (filed, folder)):
                await run("INSERT INTO documents(id,workspace_id,team_id,folder_id,title,content,created_by,updated_by,created_at,updated_at) VALUES (:id,:workspace,:team,:folder,'Doc','',:user,:user,:now,:now)", id=document, team=team, folder=place)
            await run("INSERT INTO document_links(id,document_id,workspace_id,project_id) VALUES (:id,:document,:workspace,:project)", id=cuid(), document=linked)
            await run("INSERT INTO project_repositories(id,workspace_id,project_id,name,repository_url,base_branch) VALUES (:id,:workspace,:project,'web','https://example.test/web','main')", id=repository)
            await run("INSERT INTO ui_kits(repository_id,updated_at) VALUES (:repository,:now)", repository=repository)
            await db.commit()
            await refused(409, "still has 1 issue, 2 documents, 1 UI Map item, archived ones included")

            await run("UPDATE issues SET project_id=:other WHERE project_id=:project", other=other)
            await run("DELETE FROM documents WHERE id IN (:linked,:filed)", linked=linked, filed=filed)
            await run("DELETE FROM ui_kits WHERE repository_id=:repository", repository=repository)
            template = cuid()
            await run("INSERT INTO issue_templates(id,workspace_id,name,title,project_id,created_by) VALUES (:id,:workspace,'Bug','Bug',:project,:user)", id=template)
            await db.commit()

            assert await delete_project(project, workspace, owner, db) == {"data": {"id": project}}
            assert (await run("SELECT array_agg(id) FROM projects WHERE workspace_id=:workspace")).scalar_one() == [other]
            assert (await run("SELECT COUNT(*) FROM document_folders WHERE workspace_id=:workspace AND name='Old project'")).scalar_one() == 0
            assert (await run("SELECT project_id FROM issue_templates WHERE id=:id", id=template)).scalar_one() is None
            assert (await run("SELECT COUNT(*) FROM issues WHERE project_id=:other", other=other)).scalar_one() == 1
            audit = (await run("SELECT actor_id, metadata FROM audit_logs WHERE entity_id=:project AND action='project.deleted'")).mappings().one()
            assert audit["actor_id"] == owner["id"] and audit["metadata"]["name"] == "Old project"
            await refused(404, "not found")
    finally:
        await engine.dispose()
