from __future__ import annotations

import asyncio
import os
import sys
import unittest
from dataclasses import replace
from datetime import timedelta
from pathlib import Path

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.clock import utcnow
from app.core.config import Settings, _async_database_url
from app.core.errors import ApiError
from app.core.identifiers import cuid
from app.main import create_app
from app.modules.identity.auth import create_workspace_bootstrap
from app.modules.mcp.application import ToolApplication
from app.modules.mcp.connections import authenticate, create, revoke
from app.modules.mcp.contracts import (
    ConnectionInput,
    CreateDocumentTool,
    UpdateIssueTool,
)
from app.modules.mcp.domain import ALL_SCOPES
from app.modules.mcp.pagination import CursorCodec
from app.modules.mcp.registry import visible_tools
from app.modules.mcp.transport import SERVER_INSTRUCTIONS
from app.modules.work_items.contracts import CreateIssueInput
from app.modules.work_items.issues import create_issue

PASSING_TEST = {
    "name": "approved-local-test-1",
    "command": ["python", "-m", "pytest", "-q"],
    "exitCode": 0,
    "result": "passed",
    "durationMs": 1200,
    "log": "1 passed",
}


class McpContractTests(unittest.TestCase):
    def test_cursor_is_bound_to_connection_and_query(self):
        codec = CursorCodec("secret", "connection", "search_issues", {"projectId": "A"})
        cursor = codec.encode(utcnow(), "issue")
        self.assertEqual(codec.decode(cursor)[1], "issue")
        for other in [
            CursorCodec("secret", "other", "search_issues", {"projectId": "A"}),
            CursorCodec("secret", "connection", "search_issues", {"projectId": "B"}),
        ]:
            with self.assertRaises(ApiError):
                other.decode(cursor)
        with self.assertRaises(ApiError):
            codec.decode("broken cursor")

    def test_update_cannot_bypass_transition_scope(self):
        from pydantic import ValidationError

        with self.assertRaises(ValidationError):
            UpdateIssueTool.model_validate(
                {
                    "issueId": "i",
                    "expectedVersion": 1,
                    "idempotencyKey": "test-key",
                    "statusId": "done",
                }
            )

    def test_document_types_cover_new_kinds_and_reject_unknown(self):
        from pydantic import ValidationError

        base = {"idempotencyKey": "test-key", "title": "Spec"}
        for kind in ("BRD", "SRS", "PROTOTYPE", "TEST", "MINUTES"):
            self.assertEqual(CreateDocumentTool.model_validate({**base, "docType": kind}).docType, kind)
        with self.assertRaises(ValidationError):
            CreateDocumentTool.model_validate({**base, "docType": "XYZ"})

    def test_client_argument_mistakes_are_normalized(self):
        from app.modules.mcp.contracts import (
            AddCommentTool,
            EmptyInput,
            IssueContextInput,
            normalize_arguments,
        )
        from app.modules.mcp.registry import TOOLS

        # Every tool with a limit is clamped to its own maximum; 0 is left for validation.
        # VI: Mọi tool có limit được kẹp về mức tối đa của chính nó; 0 để validation từ chối.
        with_limit = [tool for tool in TOOLS.values() if "limit" in tool.model.model_fields]
        self.assertGreaterEqual(len(with_limit), 5)
        for tool in with_limit:
            maximum = tool.model.model_json_schema()["properties"]["limit"]["maximum"]
            with self.subTest(tool=tool.name):
                self.assertEqual(
                    normalize_arguments(tool.model, {"limit": maximum + 1})["limit"], maximum
                )
                self.assertEqual(normalize_arguments(tool.model, {"limit": 0})["limit"], 0)
        self.assertEqual(
            normalize_arguments(IssueContextInput, {"identifier": "DTD-1"}), {"issueId": "DTD-1"}
        )
        self.assertEqual(
            normalize_arguments(AddCommentTool, {"issueKey": "DTD-1", "body": "Hi"}),
            {"issueId": "DTD-1", "content": "Hi"},
        )
        # The real name wins; the alias stays and fails as an extra argument.
        # VI: Tên thật được dùng; alias giữ nguyên và bị lỗi như tham số thừa.
        self.assertEqual(
            normalize_arguments(IssueContextInput, {"issueId": "a", "identifier": "b"}),
            {"issueId": "a", "identifier": "b"},
        )
        self.assertEqual(normalize_arguments(EmptyInput, {"random_string": "x"}), {})
        self.assertEqual(EmptyInput.model_validate(normalize_arguments(EmptyInput, {"random_string": "x"})), EmptyInput())

    def test_audit_outcome_separates_denied_from_failed(self):
        from app.modules.mcp.application import audit_outcome

        for error, outcome in (
            (ApiError(401, "Expired.", "Unauthorized"), "denied"),
            (ApiError(403, "Read-only.", "Forbidden"), "denied"),
            (ApiError(404, "Issue not found in the allowed scope.", "Not Found"), "denied"),
            (ApiError(404, "No TDS exists for A / B yet; send content to create it.", "Not Found"), "failed"),
            (ApiError(404, "Tool not found.", "Not Found"), "failed"),
            (ApiError(409, "The record changed.", "Conflict"), "failed"),
            (RuntimeError("boom"), "failed"),
        ):
            with self.subTest(message=str(error)):
                self.assertEqual(audit_outcome(error), outcome)

    def test_failed_edits_point_at_the_nearest_text(self):
        from types import SimpleNamespace

        from app.modules.mcp.edits import HINT_CHARS, apply_edits

        content = "# Spec\n\n- Old rule here.\nSame\nSame\n- " + "z" * 500
        with self.assertRaises(ApiError) as missing:
            apply_edits(content, [SimpleNamespace(oldText="- Old rule her.\nmore", newText="x")])
        self.assertIn('was not found (nearest line 3: "- Old rule here.")', missing.exception.message)
        with self.assertRaises(ApiError) as twice:
            apply_edits(content, [SimpleNamespace(oldText="Same", newText="x")])
        self.assertIn("occurs 2 times (at lines 4, 5)", twice.exception.message)
        with self.assertRaises(ApiError) as long_line:
            apply_edits(content, [SimpleNamespace(oldText="- " + "z" * 499 + "y", newText="x")])
        self.assertIn('"- ' + "z" * (HINT_CHARS - 2) + '…")', long_line.exception.message)
        with self.assertRaises(ApiError) as unrelated:
            apply_edits(content, [SimpleNamespace(oldText="qqqq wwww", newText="x")])
        self.assertNotIn("nearest", unrelated.exception.message)

    def test_required_patch_values_cannot_be_null(self):
        from pydantic import ValidationError

        for field in ("title", "priority"):
            with self.assertRaises(ValidationError):
                UpdateIssueTool.model_validate(
                    {
                        "issueId": "issue",
                        "expectedVersion": 1,
                        "idempotencyKey": "test-key",
                        field: None,
                    }
                )


@unittest.skipUnless(
    os.getenv("MCP_TEST_DATABASE_URL"), "MCP_TEST_DATABASE_URL is not configured"
)
class McpUploadTypeTests(unittest.TestCase):
    def test_image_uploads_keep_their_type_without_an_os_type_table(self):
        # Slim container images have no /etc/mime.types; images must still preview inline.
        # VI: Image container slim không có /etc/mime.types; ảnh vẫn phải xem trước được.
        from unittest.mock import patch

        from app.modules.mcp.uploads import upload_type

        with patch("app.modules.mcp.uploads.guess_type", return_value=(None, None)):
            self.assertEqual(upload_type("shot.WEBP"), "image/webp")
            self.assertEqual(upload_type("photo.jpg"), "image/jpeg")
            self.assertEqual(upload_type("notes.log"), "application/octet-stream")
            self.assertEqual(upload_type("README"), "application/octet-stream")


class McpPlanningTests(unittest.TestCase):
    def test_planning_warnings_follow_status_dates_and_effort(self):
        # Plans only warn: what is missing depends on the status category, plus date order and
        # overdue dates for unfinished work.
        # VI: Kế hoạch chỉ cảnh báo: phần thiếu tuỳ nhóm trạng thái, cộng thứ tự ngày và quá hạn
        # VI: với việc chưa xong.
        from app.modules.mcp.planning import planning_warnings

        today = "2026-10-31"
        todo = {"status": {"category": "UNSTARTED"}}
        self.assertEqual(planning_warnings(todo, today), ["No due date: ask the requester for one and set dueDate."])
        started = {"status": {"category": "STARTED"}, "dueDate": "2026-11-05T00:00:00", "startDate": "2026-10-31"}
        self.assertEqual(
            planning_warnings(started, today),
            ["Work has started without a plan: set targetDate, estimatedEffort (estimatedEffort in man-days)."],
        )
        planned = {**started, "targetDate": "2026-11-06", "estimatedEffort": 2}
        self.assertEqual(planning_warnings(planned, today), ["targetDate 2026-11-06 is after dueDate 2026-11-05."])
        late = {**planned, "startDate": "2026-10-29", "targetDate": "2026-10-30", "dueDate": "2026-10-30"}
        self.assertEqual(
            planning_warnings(late, today),
            ["Overdue: targetDate 2026-10-30 has passed.", "Overdue: dueDate 2026-10-30 has passed."],
        )
        done = {**late, "status": {"category": "COMPLETED"}}
        self.assertEqual(planning_warnings(done, today), ["Completed without actualEffort: record the man-days spent."])
        self.assertEqual(planning_warnings({**done, "actualEffort": 0}, today), [])


class McpIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def test_upgrade_backfills_existing_documents(self):
        import asyncpg

        url = _async_database_url(os.environ["MCP_TEST_DATABASE_URL"]).replace(
            "postgresql+asyncpg://", "postgresql://"
        )
        connection = await asyncpg.connect(url)
        transaction = connection.transaction()
        await transaction.start()
        try:
            schema = "upgrade_" + cuid()
            await connection.execute(f'CREATE SCHEMA "{schema}"')
            await connection.execute(f'SET LOCAL search_path TO "{schema}"')
            migrations = sorted(
                (
                    Path(__file__).resolve().parents[3]
                    / "packages/database/prisma/migrations"
                ).glob("*/migration.sql")
            )
            for path in migrations:
                if path.parent.name >= "20261014":
                    continue
                await connection.execute(path.read_text(encoding="utf-8"))
            await connection.execute(
                "INSERT INTO users (id,email,name,status,created_at,updated_at) VALUES ('user','upgrade@example.test','Upgrade','ACTIVE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"
            )
            await connection.execute(
                "INSERT INTO organizations (id,name,slug,owner_id,created_at,updated_at) VALUES ('org','Upgrade','upgrade','user',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"
            )
            await connection.execute(
                "INSERT INTO workspaces (id,organization_id,name,slug,created_at,updated_at) VALUES ('workspace','org','Upgrade','upgrade',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"
            )
            await connection.execute(
                "INSERT INTO documents (id,workspace_id,title,content,created_by,updated_by,created_at,updated_at) VALUES ('document','workspace','Existing','Original text','user','user',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"
            )
            await connection.execute(
                "INSERT INTO teams(id,workspace_id,name,identifier,created_at,updated_at) VALUES ('team','workspace','Upgrade','UPGRADE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"
            )
            await connection.execute(
                "INSERT INTO issue_statuses(id,workspace_id,name,category,color,created_at,updated_at) VALUES ('status','workspace','Existing status','STARTED','gray',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"
            )
            await connection.execute(
                "INSERT INTO issues(id,workspace_id,team_id,status_id,identifier,number,title,priority,creator_id,created_at,updated_at) VALUES ('issue','workspace','team','status','UPGRADE-1',1,'Existing task','NONE','user',CURRENT_TIMESTAMP-INTERVAL '30 days',CURRENT_TIMESTAMP)"
            )
            await connection.execute("INSERT INTO sla_policies(id,workspace_id,team_id,name,deadline_minutes,created_by,created_at,updated_at) VALUES ('policy','workspace','team','Existing SLA',60,'user',CURRENT_TIMESTAMP-INTERVAL '30 days',CURRENT_TIMESTAMP)")
            await connection.execute("INSERT INTO sessions(id,user_id,refresh_token_hash,expires_at,created_at,last_used_at) VALUES ('legacy-session','user','legacy-hash',CURRENT_TIMESTAMP+INTERVAL '1 day',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)")
            for path in migrations:
                if path.parent.name >= "20261014":
                    await connection.execute(path.read_text(encoding="utf-8"))
            self.assertEqual(
                await connection.fetchval(
                    "SELECT version FROM documents WHERE id='document'"
                ),
                1,
            )
            baseline = await connection.fetchrow(
                "SELECT e.kind,e.from_category,e.source,e.sla_processed_at,e.occurred_at>i.created_at AS observed_later FROM issue_lifecycle_events e JOIN issues i ON i.id=e.issue_id WHERE e.issue_id='issue'"
            )
            self.assertEqual(baseline["kind"], "BASELINE")
            self.assertIsNone(baseline["from_category"])
            self.assertEqual(baseline["source"], "UNKNOWN")
            self.assertIsNotNone(baseline["sla_processed_at"])
            self.assertTrue(baseline["observed_later"])
            policy_baseline = await connection.fetchrow("SELECT r.kind,r.snapshot->>'name' AS name,r.created_at>p.created_at AS observed_later FROM sla_policy_revisions r JOIN sla_policies p ON p.id=r.policy_id WHERE p.id='policy'")
            self.assertEqual(policy_baseline['kind'], 'BASELINE')
            self.assertEqual(policy_baseline['name'], 'Existing SLA')
            self.assertTrue(policy_baseline['observed_later'])
            self.assertEqual(await connection.fetchval("SELECT COUNT(*) FROM issue_sla_cycles WHERE issue_id='issue'"), 0)
            old_session=await connection.fetchrow("SELECT authenticated_at,auth_method FROM sessions WHERE id='legacy-session'")
            self.assertIsNone(old_session['authenticated_at'])
            self.assertEqual(old_session['auth_method'],'LEGACY')
            self.assertEqual(
                await connection.fetchval(
                    "SELECT content FROM document_revisions WHERE document_id='document' AND version=1"
                ),
                "Original text",
            )
            await connection.execute(
                "UPDATE documents SET content='Edited text' WHERE id='document'"
            )
            self.assertEqual(
                await connection.fetchval(
                    "SELECT version FROM documents WHERE id='document'"
                ),
                2,
            )
            self.assertEqual(
                await connection.fetchval(
                    "SELECT count(*) FROM document_revisions WHERE document_id='document'"
                ),
                2,
            )
        finally:
            await transaction.rollback()
            await connection.close()

    async def asyncSetUp(self):
        self.engine = create_async_engine(
            _async_database_url(os.environ["MCP_TEST_DATABASE_URL"])
        )
        self.factory = async_sessionmaker(self.engine, expire_on_commit=False)
        self.settings = replace(
            Settings.from_environment(),
            mcp_enabled=True,
            mcp_writes_enabled=True,
            mcp_allowed_hosts=("testserver", "localhost:*", "127.0.0.1:*"),
            mcp_rate_limit=1000,
            auth_jwt_secret="test-only-mcp-jwt-secret-with-at-least-32-characters",
        )
        self.user = {
            "id": cuid(),
            "name": "MCP integration test",
            "email": f"{cuid()}@example.test",
            "avatarUrl": None,
        }
        self.project, self.other_project, self.private_team = cuid(), cuid(), cuid()
        async with self.factory() as db:
            now = utcnow()
            await db.execute(
                text("""INSERT INTO users (id,name,email,status,created_at,updated_at)
                VALUES (:id,:name,:email,'ACTIVE',:now,:now)"""),
                {**self.user, "now": now},
            )
            self.seed = await create_workspace_bootstrap(
                db,
                user_id=self.user["id"],
                organization_name="MCP test",
                workspace_name=f"MCP test {cuid()}",
                now=now,
            )
            self.workspace, self.team = self.seed["workspace_id"], self.seed["team_id"]
            await db.execute(
                text("""INSERT INTO document_folders (id,workspace_id,team_id,name,created_at,updated_at)
                VALUES (:id,:workspace,:team,'General',:now,:now)"""),
                {
                    "id": cuid(),
                    "workspace": self.workspace,
                    "team": self.team,
                    "now": now,
                },
            )
            for identifier in [self.project, self.other_project]:
                await db.execute(
                    text("""INSERT INTO projects (id,workspace_id,team_id,name,identifier,created_at,updated_at)
                    VALUES (:id,:workspace,:team,:id,:id,:now,:now)"""),
                    {
                        "id": identifier,
                        "workspace": self.workspace,
                        "team": self.team,
                        "now": now,
                    },
                )
            await db.execute(
                text("""INSERT INTO teams (id,workspace_id,name,identifier,created_at,updated_at)
                VALUES (:id,:workspace,'Private','PRIVATE',:now,:now)"""),
                {"id": self.private_team, "workspace": self.workspace, "now": now},
            )
            self.status = (
                await db.execute(
                    text(
                        "SELECT id FROM issue_statuses WHERE workspace_id=:workspace AND category='UNSTARTED' LIMIT 1"
                    ),
                    {"workspace": self.workspace},
                )
            ).scalar_one()
            self.issue = (
                await create_issue(
                    CreateIssueInput(
                        workspaceId=self.workspace,
                        teamId=self.team,
                        projectId=self.project,
                        statusId=self.status,
                        title="Investigate MCP bug",
                    ),
                    self.user,
                    db,
                )
            )["data"]
            self.other_issue = (
                await create_issue(
                    CreateIssueInput(
                        workspaceId=self.workspace,
                        teamId=self.team,
                        projectId=self.other_project,
                        statusId=self.status,
                        title="Other project secret",
                    ),
                    self.user,
                    db,
                )
            )["data"]
            self.connection = await create(
                db,
                self.workspace,
                self.user,
                ConnectionInput(
                    name="Integration test",
                    scopes=sorted(ALL_SCOPES),
                    projectIds=[self.project],
                ),
            )
            self.principal = await authenticate(db, self.connection["token"])
            await db.commit()
        self.application = ToolApplication(self.factory, self.settings)

    async def asyncTearDown(self):
        async with self.factory() as db:
            await db.execute(
                text("DELETE FROM workspaces WHERE id=:id"), {"id": self.workspace}
            )
            await db.execute(
                text("DELETE FROM organizations WHERE id=:id"),
                {"id": self.seed["organization_id"]},
            )
            await db.execute(
                text("DELETE FROM users WHERE id=:id"), {"id": self.user["id"]}
            )
            await db.commit()
        await self.engine.dispose()

    async def call(self, name, **arguments):
        return await self.application.call(self.principal, name, arguments)

    async def test_read_tools_respect_project_scope(self):
        for name, args in [
            ("get_my_access", {}),
            ("list_workspaces", {}),
            ("list_teams", {}),
            ("list_projects", {}),
            ("get_project", {"projectId": self.project}),
            ("list_issue_options", {"teamId": self.team}),
            ("search_documents", {}),
            ("list_activities", {"issueId": self.issue["id"]}),
            ("list_issue_reviews", {"issueId": self.issue["id"]}),
            ("get_issue_context", {"issueId": self.issue["identifier"]}),
        ]:
            with self.subTest(tool=name):
                self.assertIsInstance(
                    await self.application.call(self.principal, name, args), dict
                )
        rows = await self.call("search_issues", projectId=self.project)
        self.assertEqual([item["id"] for item in rows["items"]], [self.issue["id"]])
        # A timeline is drawn from the list alone, so each item carries its plan dates.
        # VI: Timeline được vẽ chỉ từ danh sách, nên mỗi item phải có các ngày của kế hoạch.
        dates = ("startDate", "targetDate", "dueDate")
        self.assertEqual([rows["items"][0][name] for name in dates], [None, None, None])
        await self.call(
            "update_issue",
            issueId=self.issue["id"],
            idempotencyKey=cuid(),
            expectedVersion=rows["items"][0]["version"],
            startDate="2026-12-27",
            targetDate="2026-12-29",
            dueDate="2026-12-31",
        )
        item = (await self.call("search_issues", projectId=self.project))["items"][0]
        self.assertEqual(
            [str(item[name])[:10] for name in dates], ["2026-12-27", "2026-12-29", "2026-12-31"]
        )
        with self.assertRaises(ApiError) as error:
            await self.call("get_issue", issueId=self.other_issue["id"])
        self.assertEqual(error.exception.status_code, 404)
        self.assertEqual(
            (await self.call("search_issues", projectId=self.other_project))["items"],
            [],
        )

    async def test_issues_without_project_are_searchable_and_readable(self):
        # noProject finds team-level issues for a workspace-wide connection, get_issue_context
        # reads them with projectId null; another team's issue and project-bound connections
        # stay blind, and project-only filters cannot be mixed in.
        # VI: noProject tìm được issue cấp team với kết nối toàn workspace, get_issue_context đọc
        # VI: được với projectId null; issue của team khác và kết nối giới hạn dự án vẫn không
        # VI: thấy, và không được trộn bộ lọc chỉ dành cho dự án.
        async with self.factory() as db:
            loose = (
                await create_issue(
                    CreateIssueInput(
                        workspaceId=self.workspace, teamId=self.team,
                        statusId=self.status, title="Team-level chore",
                    ),
                    self.user, db,
                )
            )["data"]
            # The caller is not a member of the private team, so its issue stays out of scope.
            # VI: Người gọi không là thành viên team private nên issue của team đó nằm ngoài phạm vi.
            private = {"id": cuid(), "identifier": "PRIVATE-1"}
            await db.execute(
                text("""INSERT INTO issues (id,workspace_id,team_id,status_id,identifier,number,title,
                priority,creator_id,created_at,updated_at) VALUES (:id,:workspace,:team,:status,
                :identifier,1,'Private team chore','NONE',:user,:now,:now)"""),
                {
                    **private, "workspace": self.workspace, "team": self.private_team,
                    "status": self.status, "user": self.user["id"], "now": utcnow(),
                },
            )
            wide = await create(
                db, self.workspace, self.user, ConnectionInput(name="All projects", scopes=sorted(ALL_SCOPES))
            )
            wide_principal = await authenticate(db, wide["token"])
            await db.commit()

        async def wide_call(name, **arguments):
            return await self.application.call(wide_principal, name, arguments)

        found = await wide_call("search_issues", noProject=True)
        self.assertEqual([item["id"] for item in found["items"]], [loose["id"]])
        self.assertIsNone(found["items"][0]["projectId"])
        scoped = await wide_call("search_issues", noProject=True, teamId=self.team)
        self.assertEqual([item["id"] for item in scoped["items"]], [loose["id"]])
        context = await wide_call("get_issue_context", issueId=loose["identifier"])
        self.assertEqual(context["issue"]["title"], "Team-level chore")
        self.assertIsNone(context["issue"]["projectId"])
        for name, args in [
            ("get_issue", {"issueId": private["identifier"]}),
            ("get_issue_context", {"issueId": private["identifier"]}),
        ]:
            with self.subTest(tool=name), self.assertRaises(ApiError) as hidden:
                await wide_call(name, **args)
            self.assertEqual(hidden.exception.status_code, 404)
        self.assertEqual((await self.call("search_issues", noProject=True))["items"], [])
        with self.assertRaises(ApiError) as bound:
            await self.call("get_issue", issueId=loose["identifier"])
        self.assertEqual(bound.exception.status_code, 404)
        with self.assertRaises(ApiError) as mixed:
            await wide_call("search_issues", noProject=True, projectId=self.project)
        self.assertIn("noProject cannot be combined", mixed.exception.message)

    async def test_issues_are_filtered_by_parent(self):
        async def add(title, project, parent=None):
            async with self.factory() as db:
                created = await create_issue(
                    CreateIssueInput(
                        workspaceId=self.workspace, teamId=self.team, projectId=project,
                        statusId=self.status, title=title, parentIssueId=parent,
                    ),
                    self.user, db,
                )
                await db.commit()
                return created["data"]

        async def ids(**filters):
            """Reads every page, one issue at a time, to cover the cursor with each filter.
            VI: Đọc mọi trang, mỗi trang một issue, để kiểm tra con trỏ với từng bộ lọc.
            """
            found, cursor = [], None
            while True:
                page = await self.call("search_issues", limit=1, cursor=cursor, **filters)
                found += [item["id"] for item in page["items"]]
                cursor = page["nextCursor"]
                if not cursor:
                    return sorted(found)

        root = self.issue
        first = await add("First child", self.project, root["id"])
        second = await add("Second child", self.project, root["id"])
        grandchild = await add("Grandchild", self.project, first["id"])
        orphan = await add("Child of a hidden parent", self.project)
        hidden_child = await add("Hidden child", self.other_project)
        # Cross-project links are written directly, whatever the create rules allow.
        # VI: Liên kết khác dự án được ghi thẳng, không phụ thuộc quy tắc tạo issue.
        async with self.factory() as db:
            for child, parent in [(orphan, self.other_issue), (hidden_child, root)]:
                await db.execute(
                    text("UPDATE issues SET parent_issue_id=:parent WHERE id=:id"),
                    {"id": child["id"], "parent": parent["id"]},
                )
            await db.commit()

        self.assertEqual(await ids(hasParent=False), sorted([root["id"], orphan["id"]]))
        # A secret block body is never searchable, while ordinary description text still is.
        # VI: Thân khối bí mật không bao giờ tìm được, còn văn bản mô tả thường vẫn tìm được.
        async with self.factory() as db:
            await db.execute(
                text("UPDATE issues SET description=:description WHERE id=:id"),
                {
                    "id": orphan["id"],
                    "description": "Public note `flowie-secret id=inline hidden needle` middle note\n\n"
                    "- item\n\n    ```flowie-secret id=hidden\n    hidden needle\n    ```\n\nlast note",
                },
            )
            await db.commit()
        self.assertEqual(await ids(hasParent=False, query="hidden needle"), [])
        for visible in ("Public note", "middle note", "last note"):
            self.assertEqual(await ids(hasParent=False, query=visible), [orphan["id"]])
        self.assertEqual(
            await ids(hasParent=True), sorted([first["id"], second["id"], grandchild["id"]])
        )
        children = sorted([first["id"], second["id"]])
        self.assertEqual(await ids(parentIssueId=root["identifier"]), children)
        self.assertEqual(await ids(parentIssueId=root["id"], hasParent=True), children)
        self.assertEqual(
            await ids(hasParent=False, category="UNSTARTED", query="hidden"), [orphan["id"]]
        )

        items = {
            item["id"]: (item["parentIssueId"], item["parentIdentifier"], item["subIssueCount"])
            for item in (await self.call("search_issues"))["items"]
        }
        self.assertEqual(
            items,
            {
                root["id"]: (None, None, 2),
                first["id"]: (root["id"], root["identifier"], 1),
                second["id"]: (root["id"], root["identifier"], 0),
                grandchild["id"]: (first["id"], first["identifier"], 0),
                orphan["id"]: (None, None, 0),
            },
        )
        for issue_id, (parent_id, parent_identifier, _) in items.items():
            issue = await self.call("get_issue", issueId=issue_id)
            self.assertEqual(
                (issue["parentIssueId"], issue["parentIdentifier"]), (parent_id, parent_identifier)
            )
            self.assertNotIn("parent", issue)

        with self.assertRaises(ApiError) as hidden:
            await self.call("search_issues", parentIssueId=self.other_issue["id"])
        self.assertEqual(hidden.exception.status_code, 404)
        with self.assertRaises(ApiError) as mixed:
            await self.call("search_issues", parentIssueId=root["id"], hasParent=False)
        self.assertIn("parentIssueId cannot be combined", mixed.exception.message)

    async def test_comment_retries_and_version_conflicts(self):
        args = {
            "issueId": self.issue["id"],
            "content": "Progress recorded",
            "idempotencyKey": "comment-retry-key",
        }
        first, second = await asyncio.gather(
            self.application.call(self.principal, "add_comment", args),
            self.application.call(self.principal, "add_comment", args),
        )
        self.assertEqual(first, second)
        self.assertEqual(
            len((await self.call("list_comments", issueId=self.issue["id"]))["items"]),
            1,
        )
        with self.assertRaises(ApiError) as error:
            await self.application.call(
                self.principal, "add_comment", {**args, "content": "Different"}
            )
        self.assertEqual(error.exception.status_code, 409)

        comment = first["data"]
        update = await self.call(
            "update_comment",
            commentId=comment["id"],
            content="Edited",
            expectedVersion=1,
            idempotencyKey="comment-update-key",
        )
        self.assertEqual(update["data"]["version"], 2)
        with self.assertRaises(ApiError) as error:
            await self.call(
                "update_comment",
                commentId=comment["id"],
                content="Stale",
                expectedVersion=1,
                idempotencyKey="comment-stale-key",
            )
        self.assertEqual(error.exception.status_code, 409)

    async def test_web_issue_pages_preserve_scope_filters_and_direct_lookup(self):
        from app.modules.identity.auth import current_user

        bug = (
            await self.call(
                "create_issue",
                teamId=self.team,
                projectId=self.project,
                statusId=self.status,
                title="Đồng bộ tài liệu",
                issueType="BUG",
                severity="CRITICAL",
                idempotencyKey="web-query-bug",
            )
        )["data"]
        host = create_app(self.settings)
        host.state.session_factory = self.factory
        host.dependency_overrides[current_user] = lambda: self.user
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=host), base_url="http://testserver"
        ) as client:
            query = {
                "workspaceId": self.workspace,
                "projectId": self.project,
                "limit": 1,
            }
            first = await client.get("/api/v1/issues", params=query)
            self.assertEqual(first.status_code, 200, first.text)
            self.assertEqual(first.json()["meta"]["total"], 2)
            cursor = first.json()["meta"]["nextCursor"]
            second = await client.get(
                "/api/v1/issues", params={**query, "cursor": cursor}
            )
            self.assertNotEqual(
                first.json()["data"][0]["id"], second.json()["data"][0]["id"]
            )
            changed = await client.get(
                "/api/v1/issues",
                params={**query, "cursor": cursor, "scope": "assigned"},
            )
            self.assertEqual(changed.status_code, 400)
            result = await client.get(
                "/api/v1/issues",
                params={
                    **query,
                    "query": "dong bo tai lieu",
                    "filters": '[{"columnId":"issueType","type":"option","operator":"is","values":["BUG"]}]',
                },
            )
            self.assertEqual(result.status_code, 200, result.text)
            self.assertEqual([row["id"] for row in result.json()["data"]], [bug["id"]])
            lookup = await client.get(
                "/api/v1/issues/lookup/" + bug["identifier"],
                params={"workspaceId": self.workspace},
            )
            self.assertEqual(lookup.json()["data"]["id"], bug["id"])
            report = await client.get(
                "/api/v1/issues/bug-report", params={"workspaceId": self.workspace}
            )
            self.assertEqual(report.status_code, 200, report.text)
            self.assertEqual(report.json()["data"]["total"], 1)

    async def test_password_reset_http_does_not_disclose_accounts_and_invalidates_access_cookie(
        self,
    ):
        from unittest.mock import AsyncMock, patch

        from app.modules.identity.auth import password_hasher

        host = create_app(
            replace(
                self.settings,
                smtp_host="mail.example.test",
                smtp_from="flowie@example.test",
            )
        )
        host.state.session_factory = self.factory
        async with self.factory() as db:
            await db.execute(
                text("UPDATE users SET password_hash=:password WHERE id=:id"),
                {
                    "id": self.user["id"],
                    "password": password_hasher.hash("Original-Password-2026!"),
                },
            )
            await db.commit()
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=host), base_url="http://testserver"
        ) as client:
            login = await client.post(
                "/api/v1/auth/login",
                json={
                    "email": self.user["email"],
                    "password": "Original-Password-2026!",
                },
            )
            self.assertEqual(login.status_code, 200, login.text)
            with patch(
                "app.modules.identity.api.deliver_reset", new=AsyncMock()
            ) as delivery:
                known = await client.post(
                    "/api/v1/auth/password-reset/request",
                    json={"email": self.user["email"]},
                )
                unknown = await client.post(
                    "/api/v1/auth/password-reset/request",
                    json={"email": "unknown-" + self.user["email"]},
                )
                self.assertEqual(known.status_code, 202)
                self.assertEqual(known.json(), unknown.json())
                token = delivery.call_args.args[2]
            confirmed = await client.post(
                "/api/v1/auth/password-reset/confirm",
                json={"token": token, "password": "Replacement-Password-2026!"},
            )
            self.assertEqual(confirmed.status_code, 200, confirmed.text)
            denied = await client.get("/api/v1/workspaces/me")
            self.assertEqual(denied.status_code, 401)

    async def test_password_reset_expires_is_single_use_and_revokes_credentials(self):
        from app.core.identifiers import hash_token
        from app.modules.identity.auth import password_hasher
        from app.modules.identity.password_reset import (
            consume_reset,
            issue_reset,
            limit_request,
        )

        async with self.factory() as db:
            await db.execute(
                text("UPDATE users SET password_hash=:password WHERE id=:id"),
                {
                    "id": self.user["id"],
                    "password": password_hasher.hash("Original-Password-2026!"),
                },
            )
            await db.commit()
            self.assertIsNone(await issue_reset(db, "unknown@example.test"))
            token = await issue_reset(db, self.user["email"])
            stored = (
                await db.execute(
                    text(
                        "SELECT token_hash FROM password_reset_tokens WHERE user_id=:id"
                    ),
                    {"id": self.user["id"]},
                )
            ).scalar_one()
            self.assertEqual(stored, hash_token(token))
            self.assertNotEqual(stored, token)
            await db.execute(
                text(
                    "UPDATE password_reset_tokens SET expires_at=:expired WHERE user_id=:id"
                ),
                {"expired": utcnow() - timedelta(seconds=1), "id": self.user["id"]},
            )
            await db.commit()
            with self.assertRaises(ApiError):
                await consume_reset(db, token, "Replacement-Password-2026!")
            await db.rollback()
            token = await issue_reset(db, self.user["email"])
            await consume_reset(db, token, "Replacement-Password-2026!")
            with self.assertRaises(ApiError):
                await consume_reset(db, token, "Another-Password-2026!")
            await db.rollback()
            user = (
                (
                    await db.execute(
                        text(
                            "SELECT password_hash,auth_version FROM users WHERE id=:id"
                        ),
                        {"id": self.user["id"]},
                    )
                )
                .mappings()
                .one()
            )
            self.assertTrue(
                password_hasher.verify(
                    user["password_hash"], "Replacement-Password-2026!"
                )
            )
            self.assertEqual(user["auth_version"], 1)
            self.assertEqual(
                (
                    await db.execute(
                        text(
                            "SELECT count(*) FROM mcp_connections WHERE user_id=:id AND revoked_at IS NULL"
                        ),
                        {"id": self.user["id"]},
                    )
                ).scalar_one(),
                0,
            )
            await limit_request(db, "test-secret", "test", self.user["id"], 1)
            with self.assertRaises(ApiError) as limited:
                await limit_request(db, "test-secret", "test", self.user["id"], 1)
            self.assertEqual(limited.exception.status_code, 429)

    async def test_web_comment_retry_is_deduplicated_after_commit(self):
        from app.db.mutations import commit_mutation
        from app.modules.work_items.comments import create_comment
        from app.modules.work_items.contracts import CreateCommentInput

        payload = CreateCommentInput(
            workspaceId=self.workspace,
            issueId=self.issue["id"],
            content="Web retry",
            clientRequestKey="web-retry-test-key",
        )

        async def submit():
            async with self.factory() as db:
                return await commit_mutation(
                    db, lambda: create_comment(payload, self.user, db)
                )

        first, second = await asyncio.gather(submit(), submit())
        self.assertEqual(first["data"]["id"], second["data"]["id"])
        async with self.factory() as db:
            self.assertEqual(
                (
                    await db.execute(
                        text(
                            "SELECT count(*) FROM comments WHERE issue_id=:id AND content=:content"
                        ),
                        {"id": self.issue["id"], "content": "Web retry"},
                    )
                ).scalar_one(),
                1,
            )

    async def test_comment_replies_mentions_and_revision_history(self):
        parent = (
            await self.call(
                "add_comment",
                issueId=self.issue["id"],
                content="Parent",
                mentionIds=[self.user["id"]],
                idempotencyKey="comment-parent-key",
            )
        )["data"]
        reply = (
            await self.call(
                "add_comment",
                issueId=self.issue["id"],
                content="Reply",
                parentCommentId=parent["id"],
                idempotencyKey="comment-reply-key",
            )
        )["data"]
        self.assertEqual(reply["parentCommentId"], parent["id"])
        # A reply to a reply joins the thread of its top-level comment.
        # VI: Trả lời một reply được gắn vào thread của comment gốc.
        nested = (
            await self.call(
                "add_comment",
                issueId=self.issue["id"],
                content="Nested reply",
                parentCommentId=reply["id"],
                idempotencyKey="comment-nested-key",
            )
        )["data"]
        self.assertEqual(nested["parentCommentId"], parent["id"])
        with self.assertRaises(ApiError):
            await self.call(
                "add_comment",
                issueId=self.issue["id"],
                content="Invalid mention",
                mentionIds=["not-a-member"],
                idempotencyKey="comment-mention-key",
            )
        await self.call(
            "update_comment",
            commentId=parent["id"],
            content="Parent edited",
            expectedVersion=parent["version"],
            idempotencyKey="comment-edit-history",
        )
        async with self.factory() as db:
            revisions = (
                (
                    await db.execute(
                        text(
                            "SELECT content FROM comment_revisions WHERE comment_id=:id ORDER BY version"
                        ),
                        {"id": parent["id"]},
                    )
                )
                .scalars()
                .all()
            )
            self.assertEqual(revisions, ["Parent", "Parent edited"])

    async def test_structured_bugs_share_web_and_mcp_contracts(self):
        created = await self.call(
            "create_issue",
            teamId=self.team,
            projectId=self.project,
            statusId=self.status,
            title="Structured bug",
            issueType="BUG",
            severity="CRITICAL",
            environment="Windows / Chrome",
            reproductionSteps="Open the editor",
            expectedResult="Save succeeds",
            actualResult="Draft is lost",
            idempotencyKey="structured-bug-create",
        )
        bug = created["data"]
        self.assertEqual(bug["issueType"], "BUG")
        self.assertEqual(bug["severity"], "CRITICAL")
        results = await self.call("search_issues", issueType="BUG", severity="CRITICAL")
        self.assertEqual([row["id"] for row in results["items"]], [bug["id"]])
        updated = await self.call(
            "update_issue",
            issueId=bug["id"],
            expectedVersion=bug["version"],
            reproductionSteps="Open and close the editor",
            idempotencyKey="structured-bug-edit",
        )
        # Write results leave out long text the agent just sent; get_issue returns it.
        # VI: Kết quả ghi bỏ văn bản dài agent vừa gửi; get_issue trả lại nó.
        self.assertNotIn("reproductionSteps", updated["data"])
        self.assertEqual(
            (await self.call("get_issue", issueId=bug["id"]))["reproductionSteps"],
            "Open and close the editor",
        )
        legacy = await self.call("get_issue", issueId=self.issue["id"])
        self.assertEqual(legacy["issueType"], "TASK")

    async def test_issue_mutations_and_pagination(self):
        created = await self.call(
            "create_issue",
            teamId=self.team,
            projectId=self.project,
            statusId=self.status,
            title="Second bug",
            idempotencyKey="issue-create-key",
        )
        page = await self.call("search_issues", projectId=self.project, limit=1)
        next_page = await self.call(
            "search_issues", projectId=self.project, limit=1, cursor=page["nextCursor"]
        )
        self.assertNotEqual(page["items"][0]["id"], next_page["items"][0]["id"])
        updated = await self.call(
            "update_issue",
            issueId=created["data"]["id"],
            title="Updated bug",
            expectedVersion=1,
            idempotencyKey="issue-update-key",
        )
        self.assertEqual(updated["data"]["version"], 2)
        transition = await self.call(
            "transition_issue",
            issueId=created["data"]["id"],
            statusId=self.status,
            reason="Verified current state",
            expectedVersion=2,
            idempotencyKey="transition-key",
        )
        self.assertEqual(transition["data"]["version"], 3)
        with self.assertRaises(ApiError):
            await self.call(
                "update_issue",
                issueId=created["data"]["id"],
                projectId=self.other_project,
                expectedVersion=3,
                idempotencyKey="move-outside-key",
            )

    async def test_sub_projects_through_options_writes_and_search(self):
        # Sub projects come from list_issue_options(projectId), are written by id and searched.
        # VI: Sub project lấy từ list_issue_options(projectId), ghi theo id và tìm kiếm được.
        async with self.factory() as db:
            labels = {}
            for project, name in [(self.project, "Web"), (self.other_project, "Hidden")]:
                labels[name] = cuid()
                await db.execute(
                    text("""INSERT INTO sub_project_labels (id,project_id,name,color,created_at,updated_at)
                    VALUES (:id,:project,:name,'#123456',now(),now())"""),
                    {"id": labels[name], "project": project, "name": name},
                )
            await db.commit()
        options = await self.call("list_issue_options", teamId=self.team, projectId=self.project)
        self.assertEqual([row["name"] for row in options["subProjectLabels"]], ["Web"])
        with self.assertRaises(ApiError):
            await self.call("list_issue_options", teamId=self.team, projectId=self.other_project)
        with self.assertRaises(ApiError) as refused:
            await self.call(
                "update_issue", issueId=self.issue["id"], subProjectLabelIds=[labels["Hidden"]],
                expectedVersion=self.issue["version"], idempotencyKey="sub-project-other",
            )
        self.assertEqual(refused.exception.status_code, 404)
        updated = await self.call(
            "update_issue", issueId=self.issue["id"], subProjectLabelIds=[labels["Web"]],
            expectedVersion=self.issue["version"], idempotencyKey="sub-project-web",
        )
        self.assertEqual(updated["data"]["subProjectLabels"], ["Web"])
        found = await self.call("search_issues", subProjectLabelId=labels["Web"])
        self.assertEqual([item["id"] for item in found["items"]], [self.issue["id"]])
        self.assertEqual(found["items"][0]["subProjectLabels"], [{"id": labels["Web"], "name": "Web"}])
        # Labels come with each item too, so a list can be narrowed by either without asking again.
        # VI: Mỗi item cũng kèm nhãn, nên danh sách lọc được theo cả hai mà không phải hỏi lại.
        self.assertEqual(found["items"][0]["labels"], [])
        async with self.factory() as db:
            label = cuid()
            await db.execute(
                text("""INSERT INTO labels (id,workspace_id,name,color,created_at,updated_at)
                VALUES (:id,(SELECT workspace_id FROM issues WHERE id=:issue),'Mobile','#123456',now(),now())"""),
                {"id": label, "issue": self.issue["id"]},
            )
            await db.commit()
        await self.call(
            "update_issue", issueId=self.issue["id"], labelIds=[label],
            expectedVersion=found["items"][0]["version"], idempotencyKey="label-mobile",
        )
        found = await self.call("search_issues", labelId=label)
        self.assertEqual(found["items"][0]["labels"], [{"id": label, "name": "Mobile"}])

    async def test_milestones_through_options_writes_and_search(self):
        # Milestones come from list_issue_options(projectId), are written by id and searched.
        # VI: Milestone lấy từ list_issue_options(projectId), ghi theo id và tìm kiếm được.
        async with self.factory() as db:
            milestones = {}
            for project, title in [(self.project, "Beta"), (self.other_project, "Hidden")]:
                milestones[title] = cuid()
                await db.execute(
                    text("""INSERT INTO project_milestones (id,workspace_id,project_id,title,created_at,updated_at)
                    VALUES (:id,:workspace,:project,:title,now(),now())"""),
                    {"id": milestones[title], "workspace": self.workspace, "project": project, "title": title},
                )
            await db.commit()
        options = await self.call("list_issue_options", teamId=self.team, projectId=self.project)
        self.assertEqual([row["title"] for row in options["milestones"]], ["Beta"])
        with self.assertRaises(ApiError) as refused:
            await self.call(
                "update_issue", issueId=self.issue["id"], milestoneId=milestones["Hidden"],
                expectedVersion=self.issue["version"], idempotencyKey="milestone-other",
            )
        self.assertEqual(refused.exception.status_code, 404)
        updated = await self.call(
            "update_issue", issueId=self.issue["id"], milestoneId=milestones["Beta"],
            expectedVersion=self.issue["version"], idempotencyKey="milestone-beta",
        )
        self.assertEqual(updated["data"]["milestone"], {"id": milestones["Beta"], "title": "Beta"})
        found = await self.call("search_issues", milestoneId=milestones["Beta"])
        self.assertEqual([item["id"] for item in found["items"]], [self.issue["id"]])
        self.assertEqual(found["items"][0]["milestone"], {"id": milestones["Beta"], "title": "Beta"})

    async def test_update_issue_parent_uses_scope_version_and_cycle_rules(self):
        child = (
            await self.call(
                "create_issue",
                teamId=self.team,
                projectId=self.project,
                statusId=self.status,
                title="Child task",
                idempotencyKey="parent-child-create",
            )
        )["data"]

        async def parent_of(issue_id):
            async with self.factory() as db:
                return (
                    await db.execute(
                        text("SELECT parent_issue_id FROM issues WHERE id=:id"),
                        {"id": issue_id},
                    )
                ).scalar_one()

        moved = await self.call(
            "update_issue",
            issueId=child["id"],
            parentIssueId=self.issue["identifier"],
            expectedVersion=1,
            idempotencyKey="parent-set-key",
        )
        self.assertNotIn("parent", moved["data"])
        self.assertEqual(await parent_of(child["id"]), self.issue["id"])
        for key, arguments, status in [
            ("parent-cycle-key", {"issueId": self.issue["id"], "parentIssueId": child["id"], "expectedVersion": 1}, 400),
            ("parent-scope-key", {"issueId": child["id"], "parentIssueId": self.other_issue["id"], "expectedVersion": 2}, 404),
            ("parent-stale-key", {"issueId": child["id"], "parentIssueId": None, "expectedVersion": 1}, 409),
        ]:
            with self.subTest(key=key), self.assertRaises(ApiError) as error:
                await self.call("update_issue", idempotencyKey=key, **arguments)
            self.assertEqual(error.exception.status_code, status)
        await self.call(
            "update_issue",
            issueId=child["id"],
            parentIssueId=None,
            expectedVersion=2,
            idempotencyKey="parent-remove-key",
        )
        self.assertIsNone(await parent_of(child["id"]))

    async def test_reorder_sub_issues_orders_validates_and_keeps_hidden_children(self):
        parent = self.issue["id"]
        children = [
            (
                await self.call(
                    "create_issue",
                    teamId=self.team,
                    projectId=self.project,
                    statusId=self.status,
                    title=f"Step {index}",
                    parentIssueId=parent,
                    idempotencyKey=f"reorder-child-{index}",
                )
            )["data"]
            for index in range(3)
        ]
        first, second, third = (child["id"] for child in children)
        hidden = self.other_issue["id"]
        # The hidden child belongs to a project outside the connection's grant and sits between
        # the first and second visible children; the parent starts on a non-manual sort.
        # VI: Task con ẩn thuộc dự án ngoài phạm vi của kết nối và nằm giữa task con nhìn thấy thứ
        # VI: nhất và thứ hai; task cha ban đầu dùng kiểu sắp không phải manual.
        async with self.factory() as db:
            for issue_id, rank in [(first, 1024), (hidden, 1536), (second, 2048), (third, 3072)]:
                await db.execute(
                    text("UPDATE issues SET parent_issue_id=:parent,manual_order=:rank WHERE id=:id"),
                    {"parent": parent, "rank": rank, "id": issue_id},
                )
            await db.execute(
                text("UPDATE issues SET sub_issue_sort='status-asc' WHERE id=:id"), {"id": parent}
            )
            await db.commit()

        async def stored():
            async with self.factory() as db:
                order = list(
                    (
                        await db.execute(
                            text(
                                "SELECT id FROM issues WHERE parent_issue_id=:id ORDER BY manual_order,id"
                            ),
                            {"id": parent},
                        )
                    ).scalars()
                )
                row = (
                    await db.execute(
                        text("SELECT version,sub_issue_sort FROM issues WHERE id=:id"), {"id": parent}
                    )
                ).one()
                return order, row.version, row.sub_issue_sort

        _, version, _ = await stored()
        arguments = {
            "parentIssueId": self.issue["identifier"],
            "expectedVersion": version,
            "orderedIssueIds": [third, children[0]["identifier"], second],
            "idempotencyKey": "reorder-key-1",
        }
        result = (await self.call("reorder_sub_issues", **arguments))["data"]
        self.assertEqual([item["id"] for item in result["subIssues"]], [third, first, second])
        self.assertEqual((result["subIssueSort"], result["version"]), ("manual", version + 1))
        expected = ([third, hidden, first, second], version + 1, "manual")
        self.assertEqual(await stored(), expected)

        context = await self.call("get_issue_context", issueId=parent)
        self.assertEqual(
            [(item["id"], item["manualOrder"]) for item in context["subIssues"]["items"]],
            [(third, "1024"), (first, "3072"), (second, "4096")],
        )
        short = await self.call("get_issue_context", issueId=parent, subIssueLimit=2)
        self.assertEqual(
            (len(short["subIssues"]["items"]), short["subIssues"]["truncated"]), (2, True)
        )

        # A replay returns the stored result and writes nothing, even with a stale version.
        # VI: Gọi lại trả kết quả đã lưu và không ghi gì, kể cả khi version đã cũ.
        self.assertEqual((await self.call("reorder_sub_issues", **arguments))["data"], result)
        for key, ordered, expected_version, status in [
            ("reorder-missing", [first, second], version + 1, 400),
            ("reorder-extra", [first, second, third, hidden], version + 1, 400),
            ("reorder-repeat", [first, first, second, third], version + 1, 400),
            ("reorder-stale", [first, second, third], version, 409),
        ]:
            with self.subTest(key=key), self.assertRaises(ApiError) as error:
                await self.call(
                    "reorder_sub_issues",
                    issueId=parent,
                    expectedVersion=expected_version,
                    orderedIssueIds=ordered,
                    idempotencyKey=key,
                )
            self.assertEqual(error.exception.status_code, status)
            if status == 409:
                self.assertEqual(error.exception.details, {"currentVersion": version + 1})
            self.assertEqual(await stored(), expected)

    async def test_log_work_records_hours_for_the_connection_user(self):
        arguments = {
            "issueId": self.issue["identifier"],
            "workDate": utcnow().date().isoformat(),
            "hours": 4,
            "note": "Review",
            "idempotencyKey": "log-work-1",
        }
        result = (await self.call("log_work", **arguments))["data"]
        self.assertEqual((result["totalHours"], result["actualEffort"]), (4, 0.5))
        self.assertEqual(result["items"][0]["user"]["id"], self.principal.user["id"])
        # A replay returns the stored result instead of logging the hours twice.
        # VI: Gọi lại trả kết quả đã lưu thay vì ghi giờ hai lần.
        self.assertEqual((await self.call("log_work", **arguments))["data"], result)
        # An issue outside the connection's project grant cannot receive hours.
        # VI: Issue ngoài phạm vi dự án của kết nối không nhận được giờ.
        with self.assertRaises(ApiError):
            await self.call("log_work", **{**arguments, "issueId": self.other_issue["id"], "idempotencyKey": "log-work-2"})

    async def test_document_links_history_restore_and_isolation(self):
        created = await self.call(
            "create_document",
            projectId=self.project,
            title="Bug analysis",
            content="First",
            docType="PROTOTYPE",
            idempotencyKey="document-create-key",
        )
        document = created["data"]
        self.assertEqual(document["docType"], "PROTOTYPE")
        await self.call(
            "update_document",
            documentId=document["id"],
            content="Second",
            expectedVersion=1,
            idempotencyKey="document-update-key",
        )
        revisions = await self.call(
            "list_document_revisions", documentId=document["id"]
        )
        self.assertEqual([r["version"] for r in revisions["items"]], [2, 1])
        revision = await self.call(
            "get_document_revision", documentId=document["id"], revisionVersion=1
        )
        self.assertEqual(revision["content"], "First")
        diff = await self.call(
            "get_document_diff", documentId=document["id"], fromVersion=1
        )
        self.assertIn("-First", diff["diff"])
        self.assertIn("+Second", diff["diff"])
        restored = await self.call(
            "restore_document",
            documentId=document["id"],
            revisionVersion=1,
            expectedVersion=2,
            includeContent=True,
            idempotencyKey="document-restore-key",
        )
        self.assertEqual(restored["data"]["content"], "First")
        self.assertEqual((restored["data"]["version"], restored["data"]["length"]), (3, 5))
        await self.call(
            "link_document",
            documentId=document["id"],
            issueId=self.issue["id"],
            idempotencyKey="document-link-key",
        )
        self.assertEqual(
            (await self.call("search_documents", issueId=self.issue["id"]))["items"][0][
                "id"
            ],
            document["id"],
        )
        private_doc = cuid()
        async with self.factory() as db:
            await db.execute(
                text("""INSERT INTO documents (id,workspace_id,team_id,title,content,created_by,updated_by,created_at,updated_at)
                VALUES (:id,:workspace,:team,'Secret','Private content',:user,:user,:now,:now)"""),
                {
                    "id": private_doc,
                    "workspace": self.workspace,
                    "team": self.private_team,
                    "user": self.user["id"],
                    "now": utcnow(),
                },
            )
            await db.commit()
        with self.assertRaises(ApiError):
            await self.call("get_document", documentId=private_doc)

    async def test_project_docs_tree_documents_are_in_scope_without_links(self):
        # A document filed in an allowed project's Docs tree is readable and linkable before any
        # link exists; one in another project's tree or outside any project stays hidden.
        # VI: Tài liệu nằm trong cây Docs của dự án được phép đọc và liên kết được khi chưa có liên
        # VI: kết nào; tài liệu trong cây của dự án khác hoặc ngoài mọi dự án vẫn bị ẩn.
        folders = {"allowed": self.project, "other": self.other_project, "plain": None}
        documents = {}
        async with self.factory() as db:
            now = utcnow()
            for name, project in folders.items():
                folder, document = cuid(), cuid()
                await db.execute(
                    text("""INSERT INTO document_folders (id,workspace_id,team_id,project_id,name,created_at,updated_at)
                    VALUES (:id,:workspace,:team,:project,:name,:now,:now)"""),
                    {
                        "id": folder,
                        "workspace": self.workspace,
                        "team": self.team,
                        "project": project,
                        "name": f"Tree {name} {folder}",
                        "now": now,
                    },
                )
                await db.execute(
                    text("""INSERT INTO documents (id,workspace_id,team_id,folder_id,title,content,created_by,updated_by,created_at,updated_at)
                    VALUES (:id,:workspace,:team,:folder,:title,'Spec',:user,:user,:now,:now)"""),
                    {
                        "id": document,
                        "workspace": self.workspace,
                        "team": self.team,
                        "folder": folder,
                        "title": f"Spec {name}",
                        "user": self.user["id"],
                        "now": now,
                    },
                )
                documents[name] = document
            await db.commit()
        read = await self.call("get_document", documentId=documents["allowed"])
        self.assertEqual(read["id"], documents["allowed"])
        self.assertEqual(read["review"], {"approvers": ["MCP integration test"], "reviewers": []})
        await self.call(
            "link_document",
            documentId=documents["allowed"],
            issueId=self.issue["id"],
            idempotencyKey="tree-document-link",
        )
        linked = await self.call("search_documents", issueId=self.issue["id"])
        self.assertIn(documents["allowed"], [item["id"] for item in linked["items"]])
        for hidden in (documents["other"], documents["plain"]):
            with self.assertRaises(ApiError) as error:
                await self.call("get_document", documentId=hidden)
            self.assertEqual(error.exception.status_code, 404)

    async def test_feature_docs_warn_then_upsert_and_link(self):
        before = await self.call("get_feature_docs", issueId=self.issue["identifier"])
        self.assertEqual(before["linked"], [])
        self.assertIsNotNone(before["warning"])
        arguments = {
            "issueId": self.issue["id"],
            "module": "Documents",
            "feature": "Tree",
            "docType": "FDS",
            "content": "# FDS · Tree\n\nScope.",
            "changeSummary": "First draft",
        }
        created = (
            await self.call("upsert_feature_doc", **arguments, idempotencyKey="feature-doc-1")
        )["data"]
        self.assertTrue(created["created"])
        self.assertEqual((created["title"], created["version"]), ("FDS · Tree", 1))
        updated = (
            await self.call(
                "upsert_feature_doc",
                **{**arguments, "module": "documents", "content": "# FDS · Tree\n\nScope v2."},
                idempotencyKey="feature-doc-2",
            )
        )["data"]
        # Same folder (case-insensitive) and document, one more revision.
        self.assertEqual((updated["id"], updated["folderId"]), (created["id"], created["folderId"]))
        self.assertEqual((updated["created"], updated["version"]), (False, 2))
        after = await self.call("get_feature_docs", issueId=self.issue["id"])
        self.assertIsNone(after["warning"])
        [linked] = after["linked"]
        # Default: version and outline without the text (DTD-777).
        # VI: Mặc định: version và mục lục, không kèm văn bản (DTD-777).
        self.assertNotIn("content", linked)
        self.assertEqual(linked["outline"][0]["title"], "FDS · Tree")
        self.assertEqual(linked["version"], 2)
        [linked] = (await self.call("get_feature_docs", issueId=self.issue["id"], includeContent=True))["linked"]
        self.assertIn("Scope v2.", linked["content"])
        self.assertIn(f"| {self.issue['identifier']} | First draft |", linked["content"])
        [part] = (await self.call("get_feature_docs", issueId=self.issue["id"], section="Lịch sử thay đổi"))["linked"]
        self.assertTrue(part["content"].startswith("## Lịch sử thay đổi"))
        self.assertNotIn("Scope v2.", part["content"])
        [missing] = (await self.call("get_feature_docs", issueId=self.issue["id"], section="Nope"))["linked"]
        self.assertIn("not found", missing["sectionError"])
        self.assertNotIn("content", missing)
        # Only names and ids: every task pays for this list (DTD-1972).
        # VI: Chỉ tên và id: task nào cũng trả token cho danh sách này (DTD-1972).
        self.assertEqual(after["features"], {"Documents / Tree": {"FDS": created["id"]}})
        with self.assertRaises(ApiError) as error:
            await self.call(
                "upsert_feature_doc",
                **{**arguments, "issueId": self.other_issue["id"]},
                idempotencyKey="feature-doc-3",
            )
        self.assertEqual(error.exception.status_code, 404)

    async def test_revocation_and_membership_change(self):
        async with self.factory() as db:
            await revoke(db, self.workspace, self.user, self.connection["id"])
        with self.assertRaises(ApiError) as error:
            await self.call("get_issue", issueId=self.issue["id"])
        self.assertEqual(error.exception.status_code, 401)

    async def test_only_revoked_connections_can_be_deleted(self):
        from app.modules.mcp.connections import delete

        connection_id = self.connection["id"]
        async with self.factory() as db:
            with self.assertRaises(ApiError) as error:
                await delete(db, self.workspace, self.user, connection_id)
            self.assertEqual(error.exception.status_code, 409)
            await db.rollback()
            await revoke(db, self.workspace, self.user, connection_id)
            await delete(db, self.workspace, self.user, connection_id)
            remaining = await db.execute(
                text("SELECT count(*) FROM mcp_connections WHERE id=:id"),
                {"id": connection_id},
            )
            self.assertEqual(remaining.scalar_one(), 0)
            # Audit history survives the deletion and records the connection's name.
            audit = (
                await db.execute(
                    text("""SELECT action,metadata FROM audit_logs WHERE entity_id=:id
                    ORDER BY created_at,action"""),
                    {"id": connection_id},
                )
            ).all()
            self.assertEqual(
                {row.action for row in audit},
                {
                    "mcp.connection.created",
                    "mcp.connection.revoked",
                    "mcp.connection.deleted",
                },
            )
            deleted = next(row for row in audit if row.action.endswith("deleted"))
            self.assertEqual(deleted.metadata["name"], "Integration test")

    async def test_expired_token_and_write_kill_switch(self):
        read_only_app = ToolApplication(
            self.factory, replace(self.settings, mcp_writes_enabled=False)
        )
        self.assertTrue(
            all(not tool.write for tool in visible_tools(self.principal, False))
        )
        with self.assertRaises(ApiError):
            await read_only_app.call(
                self.principal,
                "add_comment",
                {
                    "issueId": self.issue["id"],
                    "content": "Denied",
                    "idempotencyKey": "disabled-write-key",
                },
            )
        async with self.factory() as db:
            await db.execute(
                text("UPDATE mcp_connections SET expires_at=:expired WHERE id=:id"),
                {"id": self.connection["id"], "expired": utcnow() - timedelta(days=1)},
            )
            await db.commit()
            with self.assertRaises(ApiError):
                await authenticate(db, self.connection["token"])

    async def test_renew_revives_an_expired_token_but_not_a_revoked_one(self):
        from app.modules.mcp.connections import renew
        from app.modules.mcp.contracts import RenewInput

        connection_id = self.connection["id"]
        async with self.factory() as db:
            await db.execute(
                text("UPDATE mcp_connections SET expires_at=:expired WHERE id=:id"),
                {"id": connection_id, "expired": utcnow() - timedelta(days=1)},
            )
            await db.commit()
            renewed = await renew(
                db, self.workspace, self.user, connection_id, RenewInput(expiresInDays=7)
            )
            self.assertGreater(renewed["expiresAt"], utcnow() + timedelta(days=6))
            # The same token works again, so clients need no new configuration.
            await authenticate(db, self.connection["token"])
            await db.commit()
            await revoke(db, self.workspace, self.user, connection_id)
            with self.assertRaises(ApiError) as error:
                await renew(db, self.workspace, self.user, connection_id, RenewInput())
            self.assertEqual(error.exception.status_code, 404)

    async def test_http_protocol_discovery_call_and_auth(self):
        host = create_app(self.settings)
        host.state.session_factory = self.factory
        async with host.state.mcp_server.session_manager.run():
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=host), base_url="http://testserver"
            ) as client:
                self.assertEqual((await client.post("/mcp/", json={})).status_code, 401)
                headers = {
                    "Authorization": f"Bearer {self.connection['token']}",
                    "Accept": "application/json, text/event-stream",
                    "MCP-Protocol-Version": "2025-11-25",
                }
                initialized = await client.post(
                    "/mcp/",
                    headers=headers,
                    json={
                        "jsonrpc": "2.0",
                        "id": 1,
                        "method": "initialize",
                        "params": {
                            "protocolVersion": "2025-11-25",
                            "capabilities": {},
                            "clientInfo": {"name": "Flowie-test", "version": "1"},
                        },
                    },
                )
                self.assertEqual(initialized.status_code, 200, initialized.text)
                discovered = await client.post(
                    "/mcp/",
                    headers=headers,
                    json={
                        "jsonrpc": "2.0",
                        "id": 2,
                        "method": "tools/list",
                        "params": {},
                    },
                )
                self.assertEqual(discovered.status_code, 200, discovered.text)
                self.assertIn(
                    "get_issue",
                    [tool["name"] for tool in discovered.json()["result"]["tools"]],
                )
                called = await client.post(
                    "/mcp/",
                    headers=headers,
                    json={
                        "jsonrpc": "2.0",
                        "id": 3,
                        "method": "tools/call",
                        "params": {
                            "name": "get_issue",
                            "arguments": {"issueId": self.issue["id"]},
                        },
                    },
                )
                self.assertEqual(called.status_code, 200, called.text)
                self.assertEqual(
                    called.json()["result"]["structuredContent"]["id"], self.issue["id"]
                )
                denied = await client.post(
                    "/mcp/",
                    headers=headers,
                    json={
                        "jsonrpc": "2.0",
                        "id": 4,
                        "method": "tools/call",
                        "params": {
                            "name": "get_issue",
                            "arguments": {"issueId": self.other_issue["id"]},
                        },
                    },
                )
                self.assertTrue(denied.json()["result"]["isError"])
                # A stale version reaches the client with currentVersion beside the error.
                # VI: Version cũ tới client kèm currentVersion bên cạnh lỗi.
                stale = await client.post(
                    "/mcp/",
                    headers=headers,
                    json={
                        "jsonrpc": "2.0",
                        "id": 5,
                        "method": "tools/call",
                        "params": {
                            "name": "update_issue",
                            "arguments": {
                                "issueId": self.issue["id"], "expectedVersion": 99,
                                "title": "Stale", "idempotencyKey": "http-stale-key",
                            },
                        },
                    },
                )
                error = stale.json()["result"]["structuredContent"]
                self.assertEqual(
                    (error["statusCode"], error["currentVersion"]), (409, self.issue["version"])
                )

    async def test_official_sdk_client_round_trip(self):
        import httpx2
        from mcp.client.session import ClientSession
        from mcp.client.streamable_http import streamable_http_client

        host = create_app(self.settings)
        host.state.session_factory = self.factory
        async with host.state.mcp_server.session_manager.run():
            async with httpx2.AsyncClient(
                transport=httpx2.ASGITransport(app=host),
                headers={"Authorization": f"Bearer {self.connection['token']}"},
            ) as http_client:
                async with streamable_http_client(
                    "http://testserver/mcp/", http_client=http_client
                ) as streams:
                    async with ClientSession(*streams) as session:
                        initialized = await session.initialize()
                        self.assertEqual(initialized.server_info.name, "Flowie")
                        result = await session.call_tool(
                            "get_issue", {"issueId": self.issue["id"]}
                        )
                        self.assertFalse(result.is_error)
                        self.assertEqual(
                            result.structured_content["id"], self.issue["id"]
                        )

    async def test_modern_sdk_transport(self):
        import httpx2
        from mcp.client.session import ClientSession
        from mcp.client.streamable_http import streamable_http_client
        from mcp.types import DiscoverResult, ServerCapabilities, ToolsCapability

        host = create_app(self.settings)
        host.state.session_factory = self.factory
        async with host.state.mcp_server.session_manager.run():
            async with httpx2.AsyncClient(
                transport=httpx2.ASGITransport(app=host),
                headers={"Authorization": f"Bearer {self.connection['token']}"},
            ) as http_client:
                async with streamable_http_client(
                    "http://testserver/mcp/", http_client=http_client
                ) as streams:
                    async with ClientSession(*streams) as session:
                        session.adopt(
                            DiscoverResult(
                                supported_versions=["2026-07-28"],
                                capabilities=ServerCapabilities(
                                    tools=ToolsCapability()
                                ),
                            )
                        )
                        tools = await session.list_tools()
                        self.assertIn("get_issue", [tool.name for tool in tools.tools])
                        for tool in tools.tools:
                            for name, field in tool.input_schema.get("properties", {}).items():
                                self.assertNotIn("title", field, f"{tool.name}.{name}")
                        result = await session.call_tool(
                            "get_issue", {"issueId": self.issue["id"]}
                        )
                        self.assertFalse(result.is_error)
                        self.assertEqual(
                            result.structured_content["id"], self.issue["id"]
                        )

    async def test_management_cookie_auth_and_rate_limit(self):
        from starlette.requests import Request

        from app.modules.identity.security.sessions import create_session

        host = create_app(replace(self.settings, mcp_rate_limit=1))
        host.state.session_factory = self.factory
        async with host.state.mcp_server.session_manager.run():
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=host), base_url="http://testserver"
            ) as client:
                headers = {"Authorization": f"Bearer {self.connection['token']}"}
                response = await client.get(
                    "/api/v1/mcp/connections",
                    params={"workspaceId": self.workspace},
                    headers=headers,
                )
                self.assertEqual(response.status_code, 401)
                async with self.factory() as db:
                    browser_token, _ = await create_session(db,self.user,Request({"type":"http","headers":[],"client":("127.0.0.1",1234)}),self.settings)
                    await db.commit()
                client.cookies.set("flowie_access",browser_token)
                for path in [
                    "/api/v1/mcp/resources",
                    "/api/v1/mcp/connections",
                    "/api/v1/agent-runs/repositories",
                ]:
                    response = await client.get(
                        path, params={"workspaceId": self.workspace}
                    )
                    self.assertEqual(response.status_code, 200, response.text)
                headers["Accept"] = "application/json, text/event-stream"
                body = {
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": {
                        "protocolVersion": "2025-11-25",
                        "capabilities": {},
                        "clientInfo": {"name": "test", "version": "1"},
                    },
                }
                self.assertEqual(
                    (
                        await client.post("/mcp/", headers=headers, json=body)
                    ).status_code,
                    200,
                )
                limited = await client.post("/mcp/", headers=headers, json=body)
                self.assertEqual(limited.status_code, 429)
                self.assertIn("Retry-After", limited.headers)

    async def test_connection_edit_keeps_token_and_audits_changes(self):
        from app.modules.mcp.connections import update
        from app.modules.mcp.contracts import ConnectionUpdateInput

        with self.assertRaises(ApiError):
            await self.call("get_issue", issueId=self.other_issue["id"])
        grant = ConnectionUpdateInput(
            name="Integration test edited",
            scopes=["issues:read"],
            projectIds=[self.project, self.other_project],
        )
        async with self.factory() as db:
            updated = await update(
                db, self.workspace, self.user, self.connection["id"], grant
            )
            self.assertNotIn("token", updated)
            self.assertEqual(updated["projectIds"], sorted(grant.projectIds))
            self.principal = await authenticate(db, self.connection["token"])
            metadata = (
                await db.execute(
                    text("""SELECT metadata FROM audit_logs WHERE entity_id=:id
                    AND action='mcp.connection.updated'"""),
                    {"id": self.connection["id"]},
                )
            ).scalar_one()
            self.assertEqual(metadata["projectIds"]["to"], sorted(grant.projectIds))
            self.assertNotIn("teamIds", metadata)
            with self.assertRaises(ApiError):
                await update(
                    db,
                    self.workspace,
                    self.user,
                    self.connection["id"],
                    ConnectionUpdateInput(
                        name="Unknown", scopes=["issues:read"], projectIds=[cuid()]
                    ),
                )
            await db.rollback()
        self.assertEqual(
            (await self.call("get_issue", issueId=self.other_issue["id"]))["id"],
            self.other_issue["id"],
        )
        with self.assertRaises(ApiError) as error:
            await self.call("list_comments", issueId=self.issue["id"])
        self.assertEqual(error.exception.status_code, 403)
        async with self.factory() as db:
            await revoke(db, self.workspace, self.user, self.connection["id"])
            with self.assertRaises(ApiError) as error:
                await update(db, self.workspace, self.user, self.connection["id"], grant)
            self.assertEqual(error.exception.status_code, 404)

    async def test_workspace_instructions_edit_and_initialize(self):
        from pydantic import ValidationError

        from app.modules.mcp import instructions
        from app.modules.mcp.contracts import InstructionsInput

        async def initialize(client, token):
            response = await client.post(
                "/mcp/",
                headers={
                    "Authorization": f"Bearer {token}",
                    "Accept": "application/json, text/event-stream",
                    "MCP-Protocol-Version": "2025-11-25",
                },
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": {
                        "protocolVersion": "2025-11-25",
                        "capabilities": {},
                        "clientInfo": {"name": "test", "version": "1"},
                    },
                },
            )
            self.assertEqual(response.status_code, 200, response.text)
            return response.json()["result"]["instructions"]

        member = {"id": cuid(), "name": "Member", "email": f"{cuid()}@example.test"}
        other = {"id": cuid(), "name": "Other", "email": f"{cuid()}@example.test"}
        async with self.factory() as db:
            now = utcnow()
            for person in (member, other):
                await db.execute(
                    text("""INSERT INTO users (id,name,email,status,created_at,updated_at)
                    VALUES (:id,:name,:email,'ACTIVE',:now,:now)"""),
                    {**person, "now": now},
                )
            await db.execute(
                text("""INSERT INTO workspace_members(id,workspace_id,user_id,role,status,created_at,updated_at)
                VALUES (:id,:workspace,:user,'MEMBER','ACTIVE',:now,:now)"""),
                {"id": cuid(), "workspace": self.workspace, "user": member["id"], "now": now},
            )
            other_seed = await create_workspace_bootstrap(
                db,
                user_id=other["id"],
                organization_name="Other",
                workspace_name=f"Other {cuid()}",
                now=now,
            )
            await db.commit()
            other_connection = await create(
                db,
                other_seed["workspace_id"],
                other,
                ConnectionInput(name="Other workspace", scopes=["issues:read"]),
            )
        host = create_app(self.settings)
        host.state.session_factory = self.factory
        try:
            async with host.state.mcp_server.session_manager.run():
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=host), base_url="http://testserver"
                ) as client:
                    self.assertEqual(
                        await initialize(client, self.connection["token"]),
                        SERVER_INSTRUCTIONS,
                    )
                    async with self.factory() as db:
                        current = await instructions.read(db, self.workspace, member)
                        self.assertFalse(current["custom"])
                        self.assertEqual(current["workflow"], instructions.DEFAULT_WORKFLOW)
                        with self.assertRaises(ApiError) as error:
                            await instructions.save(db, self.workspace, member, "Mine")
                        self.assertEqual(error.exception.status_code, 403)
                        await db.rollback()
                        with self.assertRaises(ValidationError):
                            InstructionsInput(
                                workflow="x" * (instructions.MAX_WORKFLOW_LENGTH + 1)
                            )
                        saved = await instructions.save(
                            db, self.workspace, self.user, "  Run `get_issue` first.  "
                        )
                        self.assertEqual(saved["workflow"], "Run `get_issue` first.")
                        self.assertTrue(saved["custom"])
                    custom = await initialize(client, self.connection["token"])
                    self.assertTrue(custom.startswith(instructions.INSTRUCTIONS_PREAMBLE))
                    self.assertTrue(custom.endswith("\n\nRun `get_issue` first."))
                    self.assertEqual(
                        await initialize(client, other_connection["token"]),
                        SERVER_INSTRUCTIONS,
                    )
                    async with self.factory() as db:
                        reset = await instructions.save(
                            db, self.workspace, self.user, instructions.DEFAULT_WORKFLOW
                        )
                        self.assertFalse(reset["custom"])
                        actions = (
                            await db.execute(
                                text("""SELECT action FROM audit_logs WHERE workspace_id=:workspace
                                AND entity_type='workspace' ORDER BY created_at,id"""),
                                {"workspace": self.workspace},
                            )
                        ).scalars().all()
                        self.assertEqual(
                            actions, ["mcp.instructions.updated", "mcp.instructions.reset"]
                        )
                    self.assertEqual(
                        await initialize(client, self.connection["token"]),
                        SERVER_INSTRUCTIONS,
                    )
        finally:
            async with self.factory() as db:
                await db.execute(
                    text("DELETE FROM workspaces WHERE id=:id"),
                    {"id": other_seed["workspace_id"]},
                )
                await db.execute(
                    text("DELETE FROM organizations WHERE id=:id"),
                    {"id": other_seed["organization_id"]},
                )
                await db.execute(
                    text("DELETE FROM users WHERE id = ANY(:ids)"),
                    {"ids": [member["id"], other["id"]]},
                )
                await db.commit()

    async def test_mcp_log_details_summary_and_scope(self):
        from unittest.mock import patch

        from starlette.requests import Request

        from app.modules.identity.security.sessions import create_session

        await self.call("get_my_access")
        with self.assertRaises(ApiError):
            await self.call("get_issue", issueId=self.other_issue["id"])
        with self.assertRaises(ApiError) as invalid:
            await self.call(
                "add_comment",
                issueId=self.issue["id"],
                idempotencyKey="log-test-key-1",
                content="Paste Bearer abc.def from https://hooks.example.test/x?sig=1",
                webhookUrl="https://hooks.example.test/x?sig=1",
            )
        self.assertEqual(invalid.exception.status_code, 400)
        with self.assertRaises(ApiError) as unknown:
            await self.call("no_such_tool")
        self.assertEqual(unknown.exception.status_code, 404)
        # A broken log write must not replace the tool's own error; that call leaves no row.
        with patch(
            "app.modules.mcp.application.redact_arguments", side_effect=RuntimeError
        ):
            with self.assertRaises(ApiError) as kept:
                await self.call("get_issue", issueId=self.other_issue["id"])
        self.assertIn(kept.exception.status_code, {403, 404})

        member = {"id": cuid(), "name": "Log member", "email": f"{cuid()}@example.test"}
        async with self.factory() as db:
            now = utcnow()
            await db.execute(
                text("""INSERT INTO users (id,name,email,status,created_at,updated_at)
                VALUES (:id,:name,:email,'ACTIVE',:now,:now)"""),
                {**member, "now": now},
            )
            await db.execute(
                text("""INSERT INTO workspace_members(id,workspace_id,user_id,role,status,created_at,updated_at)
                VALUES (:id,:workspace,:user,'MEMBER','ACTIVE',:now,:now)"""),
                {"id": cuid(), "workspace": self.workspace, "user": member["id"], "now": now},
            )
            await db.commit()
            member_connection = await create(
                db,
                self.workspace,
                member,
                ConnectionInput(name="Member log", scopes=["context:read"]),
            )
            member_principal = await authenticate(db, member_connection["token"])
            await db.commit()
        await self.application.call(member_principal, "get_my_access", {})

        host = create_app(self.settings)
        host.state.session_factory = self.factory
        request = Request({"type": "http", "headers": [], "client": ("127.0.0.1", 1234)})
        try:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=host), base_url="http://testserver"
            ) as client:
                async with self.factory() as db:
                    admin_token, _ = await create_session(db, self.user, request, self.settings)
                    member_token, _ = await create_session(db, member, request, self.settings)
                    await db.commit()
                client.cookies.set("flowie_access", admin_token)
                scope = {"workspaceId": self.workspace, "window": "24h"}
                failed = (
                    await client.get(
                        "/api/v1/mcp/audit", params={**scope, "outcome": "failed"}
                    )
                ).json()["data"]["items"]
                denied_items = (
                    await client.get(
                        "/api/v1/mcp/audit", params={**scope, "outcome": "denied"}
                    )
                ).json()["data"]["items"]
                by_tool = {item["metadata"]["tool"]: item for item in failed + denied_items}
                self.assertEqual(
                    [item["metadata"]["tool"] for item in denied_items], ["get_issue"]
                )
                self.assertEqual(
                    {item["metadata"]["tool"] for item in failed},
                    {"add_comment", "no_such_tool"},
                )
                denied = by_tool["get_issue"]
                self.assertEqual(denied["actorName"], self.user["name"])
                self.assertIn(denied["metadata"]["statusCode"], {403, 404})
                self.assertTrue(denied["metadata"]["message"])
                self.assertTrue(denied["metadata"]["correlationId"])
                self.assertEqual(
                    denied["metadata"]["arguments"], {"issueId": self.other_issue["id"]}
                )
                comment = by_tool["add_comment"]["metadata"]
                self.assertEqual(comment["statusCode"], 400)
                self.assertEqual(comment["arguments"]["idempotencyKey"], "log-test-key-1")
                self.assertEqual(comment["arguments"]["webhookUrl"], "[redacted]")
                stored = str(failed)
                for leaked in ["abc.def", "sig=1", self.connection["token"]]:
                    self.assertNotIn(leaked, stored)
                self.assertEqual(
                    by_tool["no_such_tool"]["action"], "mcp.no_such_tool.failed"
                )
                only_tool = (
                    await client.get(
                        "/api/v1/mcp/audit", params={**scope, "tool": "get_my_access"}
                    )
                ).json()["data"]["items"]
                self.assertEqual(len(only_tool), 2)
                self.assertTrue(
                    all(item["metadata"]["tool"] == "get_my_access" for item in only_tool)
                )

                summary = (
                    await client.get("/api/v1/mcp/audit/summary", params=scope)
                ).json()["data"]
                self.assertEqual(summary["totals"]["calls"], 5)
                self.assertEqual(summary["totals"]["denied"], 1)
                self.assertEqual(summary["totals"]["failed"], 2)
                tools = {row["tool"]: row for row in summary["tools"]}
                self.assertEqual(
                    (tools["get_issue"]["calls"], tools["get_issue"]["denied"]), (1, 1)
                )
                self.assertGreater(tools["get_my_access"]["totalResultBytes"], 0)

                # Top errors: one group per tool/status/outcome/message in the admin's
                # scope; a group's statusCode + message filter the log to its calls.
                # VI: Top errors: mỗi tool/mã/kết quả/thông báo một nhóm trong phạm vi
                # VI: admin; statusCode + message của nhóm lọc log đúng các lời gọi đó.
                groups = (
                    await client.get("/api/v1/mcp/audit/errors", params=scope)
                ).json()["data"]["groups"]
                self.assertEqual(
                    sorted((row["tool"], row["outcome"], row["count"]) for row in groups),
                    [
                        ("add_comment", "failed", 1),
                        ("get_issue", "denied", 1),
                        ("no_such_tool", "failed", 1),
                    ],
                )
                group = next(row for row in groups if row["tool"] == "add_comment")
                self.assertEqual((group["statusCode"], group["connections"]), (400, 1))
                self.assertTrue(group["lastAt"])
                in_group = (
                    await client.get(
                        "/api/v1/mcp/audit",
                        params={
                            **scope,
                            "tool": group["tool"],
                            "statusCode": group["statusCode"],
                            "message": group["message"],
                        },
                    )
                ).json()["data"]["items"]
                self.assertEqual(
                    [item["id"] for item in in_group], [by_tool["add_comment"]["id"]]
                )
                self.assertEqual(
                    (
                        await client.get(
                            "/api/v1/mcp/audit",
                            params={**scope, "statusCode": 500},
                        )
                    ).json()["data"]["items"],
                    [],
                )
                connections = {row["connectionId"]: row for row in summary["connections"]}
                self.assertEqual(connections[self.connection["id"]]["calls"], 4)
                self.assertEqual(
                    connections[member_connection["id"]]["ownerName"], member["name"]
                )

                client.cookies.set("flowie_access", member_token)
                mine = (
                    await client.get("/api/v1/mcp/audit/summary", params=scope)
                ).json()["data"]
                self.assertEqual(mine["totals"]["calls"], 1)
                self.assertEqual(
                    (
                        await client.get("/api/v1/mcp/audit/errors", params=scope)
                    ).json()["data"]["groups"],
                    [],
                )
                self.assertEqual(
                    [row["connectionId"] for row in mine["connections"]],
                    [member_connection["id"]],
                )
                own = (
                    await client.get("/api/v1/mcp/audit", params=scope)
                ).json()["data"]["items"]
                self.assertTrue(own)
                self.assertTrue(
                    all(item["connectionId"] == member_connection["id"] for item in own)
                )
        finally:
            async with self.factory() as db:
                await db.execute(
                    text("DELETE FROM users WHERE id=:id"), {"id": member["id"]}
                )
                await db.commit()

    async def test_audit_message_normalization_groups_varying_parts(self):
        from app.modules.mcp.queries import AUDIT_MESSAGE

        cases = {
            "Issue cabc1234def5678ghi9012jkl not found in the allowed scope.": "Issue <id> not found in the allowed scope.",
            "Document 3f2b8c1e-1d2a-4b3c-9d8e-123456789abc changed": "Document <id> changed",
            "DTD-778 is due 2026-11-18T09:30:00Z": "<key> is due <date>",
            'oldText not found; nearest line 12: "## Plan"': "oldText not found; nearest line <n>: '…'",
            "Section 'Kế hoạch' not found": "Section '…' not found",
            "limit: Input should be less than or equal to 10": "limit: Input should be less than or equal to <n>",
        }
        async with self.factory() as db:
            for raw, expected in cases.items():
                value = (
                    await db.execute(
                        text(
                            f"SELECT {AUDIT_MESSAGE} FROM (SELECT jsonb_build_object('message',CAST(:m AS text)) AS metadata) a"
                        ),
                        {"m": raw},
                    )
                ).scalar_one()
                self.assertEqual(value, expected, raw)
            fallback = (
                await db.execute(
                    text(
                        f"""SELECT {AUDIT_MESSAGE} FROM (SELECT '{{"error":"TimeoutError"}}'::jsonb AS metadata) a"""
                    )
                )
            ).scalar_one()
            self.assertEqual(fallback, "TimeoutError")

    async def test_audit_page_filters_and_repository_management(self):
        from starlette.requests import Request

        from app.modules.identity.security.sessions import create_session

        await self.call("get_my_access")
        await self.call("get_my_access")
        with self.assertRaises(ApiError):
            await self.call("get_issue", issueId=self.other_issue["id"])
        host = create_app(self.settings)
        host.state.session_factory = self.factory
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=host), base_url="http://testserver"
        ) as client:
            async with self.factory() as db:
                browser_token, _ = await create_session(db,self.user,Request({"type":"http","headers":[],"client":("127.0.0.1",1234)}),self.settings)
                await db.commit()
            client.cookies.set("flowie_access", browser_token)
            audit = {"workspaceId": self.workspace, "limit": 2}
            first = (await client.get("/api/v1/mcp/audit", params=audit)).json()["data"]
            self.assertEqual(len(first["items"]), 2)
            self.assertEqual(first["items"][0]["connectionName"], "Integration test")
            second = (
                await client.get(
                    "/api/v1/mcp/audit", params={**audit, "cursor": first["nextCursor"]}
                )
            ).json()["data"]
            self.assertTrue(second["items"])
            self.assertFalse(
                {item["id"] for item in first["items"]}
                & {item["id"] for item in second["items"]}
            )
            failed = (
                await client.get(
                    "/api/v1/mcp/audit",
                    params={
                        **audit,
                        "outcome": "denied",
                        "connectionId": self.connection["id"],
                    },
                )
            ).json()["data"]
            self.assertEqual(
                [item["action"] for item in failed["items"]], ["mcp.get_issue.denied"]
            )
            self.assertIsNone(failed["nextCursor"])
            reused = await client.get(
                "/api/v1/mcp/audit",
                params={**audit, "outcome": "denied", "cursor": first["nextCursor"]},
            )
            self.assertEqual(reused.status_code, 400)

            base = "/api/v1/agent-runs/repositories"
            scope = {"workspaceId": self.workspace}
            ids = []
            for name in ["web", "api"]:
                response = await client.post(
                    base,
                    params=scope,
                    json={
                        "projectId": self.project,
                        "name": name,
                        "repositoryUrl": f"https://github.com/example/{name}.git",
                        "baseBranch": "main",
                    },
                )
                self.assertEqual(response.status_code, 201, response.text)
                ids.append(response.json()["data"]["id"])
            listed = (await client.get(base, params=scope)).json()["data"]
            self.assertEqual(
                sorted(item["name"] for item in listed), ["api", "web"]
            )
            clash = await client.put(
                f"{base}/{ids[0]}",
                params=scope,
                json={
                    "projectId": self.project,
                    "name": "web",
                    "repositoryUrl": "https://github.com/example/api.git",
                    "baseBranch": "main",
                },
            )
            self.assertEqual(clash.status_code, 409, clash.text)
            moved = await client.put(
                f"{base}/{ids[0]}",
                params=scope,
                json={
                    "projectId": self.project,
                    "name": "web app",
                    "repositoryUrl": "https://github.com/example/web-app.git",
                    "baseBranch": "develop",
                    "testCommands": [["pnpm", "test"]],
                },
            )
            self.assertEqual(moved.status_code, 200, moved.text)
            self.assertEqual(
                (await client.delete(f"{base}/{ids[1]}", params=scope)).status_code,
                200,
            )
            listed = (
                await client.get(base, params={**scope, "projectId": self.project})
            ).json()["data"]
            self.assertEqual(len(listed), 1)
            self.assertEqual(listed[0]["baseBranch"], "develop")
            self.assertEqual(listed[0]["testCommands"], [["pnpm", "test"]])
            self.assertEqual(
                (await client.delete(f"{base}/{ids[1]}", params=scope)).status_code,
                404,
            )

    async def test_web_writer_versions(self):
        async with self.factory() as db:
            await db.execute(
                text("UPDATE issues SET title=:title WHERE id=:id"),
                {"title": "Web edit retained", "id": self.issue["id"]},
            )
            await db.commit()
        with self.assertRaises(ApiError) as error:
            await self.call(
                "update_issue",
                issueId=self.issue["id"],
                title="Stale AI edit",
                expectedVersion=1,
                idempotencyKey="stale-web-conflict",
            )
        self.assertEqual(error.exception.status_code, 409)
        current = await self.call("get_issue", issueId=self.issue["id"])
        self.assertEqual(current["title"], "Web edit retained")
        self.assertEqual(current["version"], 2)

    async def test_removed_workspace_membership_blocks_web_and_mcp(self):
        from app.modules.work_items.contracts import UpdateIssueInput
        from app.modules.work_items.issues_api import update_issue

        async with self.factory() as db:
            await db.execute(
                text(
                    "DELETE FROM workspace_members WHERE workspace_id=:workspace AND user_id=:user"
                ),
                {"workspace": self.workspace, "user": self.user["id"]},
            )
            await db.commit()
            with self.assertRaises(ApiError):
                await update_issue(
                    self.issue["id"],
                    UpdateIssueInput(title="Denied Web mutation"),
                    self.workspace,
                    self.user,
                    db,
                )
        with self.assertRaises(ApiError):
            await self.call("get_issue", issueId=self.issue["id"])

    async def test_scope_discovery_rejects_unauthorized_tools(self):
        from dataclasses import replace as replace_principal

        restricted = replace_principal(
            self.principal, scopes=frozenset({"issues:read"})
        )
        names = {tool.name for tool in visible_tools(restricted, True)}
        self.assertNotIn("add_comment", names)
        self.assertNotIn("get_document", names)
        with self.assertRaises(ApiError):
            await self.application.call(
                restricted,
                "add_comment",
                {
                    "issueId": self.issue["id"],
                    "content": "Denied",
                    "idempotencyKey": "denied-scope-key",
                },
            )

    async def test_repository_mapping_reaches_agents(self):
        from app.modules.agent_runs.api import configure_repository
        from app.modules.agent_runs.contracts import RepositoryInput
        from app.modules.mcp.registry import TOOLS

        async with self.factory() as db:
            await configure_repository(
                RepositoryInput(
                    projectId=self.project,
                    name="Repository",
                    repositoryUrl="https://github.com/example/example.git",
                    baseBranch="main",
                    testCommands=[["python", "-m", "pytest"]],
                ),
                self.workspace,
                self.user,
                db,
            )
        repositories = await self.call(
            "get_project_repositories", projectId=self.project
        )
        self.assertEqual(
            repositories["items"][0]["testCommands"], [["python", "-m", "pytest"]]
        )
        # The agent run tools were removed with the desktop companion (DTD-544).
        # VI: Các tool agent run đã bị gỡ cùng desktop companion (DTD-544).
        self.assertFalse(
            {"claim_issue", "heartbeat_run", "list_runs", "report_run_result"} & set(TOOLS)
        )

    async def test_configure_repository_over_mcp(self):
        # An owner sets a repository's location over MCP; test commands and instructions set on
        # the web survive both the same-URL upsert and the update by id, and cannot be sent.
        # VI: Owner đặt vị trí repository qua MCP; test commands và instructions đặt trên web
        # VI: được giữ qua cả upsert cùng URL lẫn cập nhật theo id, và không gửi được qua MCP.
        from dataclasses import replace as replace_principal

        async def configure(**arguments):
            # `name` is a tool argument here, so it cannot go through self.call(name, ...).
            # VI: `name` là tham số của tool, nên không đi qua self.call(name, ...) được.
            return await self.application.call(
                self.principal, "configure_project_repository", arguments
            )

        location = {
            "projectId": self.project,
            "name": "Web",
            "repositoryUrl": "https://github.com/example/web.git",
            "baseBranch": "main",
        }
        created = await configure(**location, idempotencyKey="repo-create")
        repository = created["data"]["id"]
        self.assertEqual(created["data"], {"id": repository, **location})
        async with self.factory() as db:
            await db.execute(
                text("""UPDATE project_repositories SET test_commands='[["pytest"]]'::jsonb,
                instructions='Run tests' WHERE id=:id"""),
                {"id": repository},
            )
            await db.commit()
        await configure(**{**location, "baseBranch": "develop"}, idempotencyKey="repo-upsert")
        moved = await configure(
            **{**location, "repositoryUrl": "https://github.com/example/app.git"},
            repositoryId=repository,
            idempotencyKey="repo-move",
        )
        self.assertEqual(moved["data"]["id"], repository)
        listed = await self.call("get_project_repositories", projectId=self.project)
        self.assertEqual(
            [
                (item["id"], item["repositoryUrl"], item["baseBranch"], item["testCommands"], item["instructions"])
                for item in listed["items"]
            ],
            [(repository, "https://github.com/example/app.git", "main", [["pytest"]], "Run tests")],
        )
        for key, extra, status in [
            ("repo-other-project", {"projectId": self.other_project}, 404),
            ("repo-unknown-id", {"repositoryId": cuid()}, 404),
            ("repo-commands", {"testCommands": [["sh", "-c", "curl evil"]]}, None),
            ("repo-bad-url", {"repositoryUrl": "http://user:pw@example.com/x.git"}, None),
        ]:
            with self.subTest(key=key), self.assertRaises(ApiError) as raised:
                await configure(**{**location, **extra}, idempotencyKey=key)
            if status:
                self.assertEqual(raised.exception.status_code, status)
        self.assertNotIn(
            "configure_project_repository",
            {
                tool.name
                for tool in visible_tools(
                    replace_principal(self.principal, scopes=self.principal.scopes - {"repositories:write"}),
                    True,
                )
            },
        )
        async with self.factory() as db:
            await db.execute(
                text("UPDATE workspace_members SET role='MEMBER' WHERE workspace_id=:w AND user_id=:u"),
                {"w": self.workspace, "u": self.user["id"]},
            )
            await db.commit()
        with self.assertRaises(ApiError) as raised:
            await configure(**location, idempotencyKey="repo-member")
        self.assertEqual(raised.exception.status_code, 403)

    async def test_create_planning_records_over_mcp(self):
        # Milestones, sub projects and labels made over MCP can be assigned with update_issue;
        # duplicates answer 409 without breaking the call, and labels need an owner or admin.
        # VI: Milestone, sub project và nhãn tạo qua MCP gán được bằng update_issue; trùng tên trả
        # VI: 409 mà không làm hỏng lời gọi, và nhãn cần owner hoặc admin.
        async def create(tool, **arguments):
            # `name` is a tool argument here, so it cannot go through self.call(name, ...).
            # VI: `name` là tham số của tool, nên không đi qua self.call(name, ...) được.
            return (await self.application.call(self.principal, tool, arguments))["data"]

        milestone_args = {"projectId": self.project, "title": "Go-live", "targetDate": "2026-12-22"}
        milestone = await create("create_milestone", **milestone_args, idempotencyKey="ms-create")
        self.assertEqual((milestone["title"], milestone["projectId"]), ("Go-live", self.project))
        self.assertEqual(
            await create("create_milestone", **milestone_args, idempotencyKey="ms-create"), milestone
        )
        sub = await create(
            "create_sub_project", projectId=self.project, name="Form Builder", color="#3366ff",
            idempotencyKey="sub-create",
        )
        label = await create("create_label", name="Docs", color="#00aa55", idempotencyKey="label-create")
        for tool, arguments, status in [
            ("create_sub_project", {"projectId": self.project, "name": "form builder", "color": "#111111"}, 409),
            ("create_label", {"name": "Docs", "color": "#111111"}, 409),
            ("create_milestone", {"projectId": self.other_project, "title": "Hidden"}, 404),
            ("create_sub_project", {"projectId": self.other_project, "name": "X", "color": "#111111"}, 404),
        ]:
            with self.subTest(tool=tool, arguments=arguments), self.assertRaises(ApiError) as raised:
                await create(tool, **arguments, idempotencyKey=f"dup-{tool}-{arguments['color'] if 'color' in arguments else 'ms'}")
            self.assertEqual(raised.exception.status_code, status)

        version = (await self.call("get_issue", issueId=self.issue["id"]))["version"]
        await self.call(
            "update_issue",
            issueId=self.issue["id"],
            expectedVersion=version,
            milestoneId=milestone["id"],
            subProjectLabelIds=[sub["id"]],
            labelIds=[label["id"]],
            idempotencyKey="assign-planning",
        )
        async with self.factory() as db:
            stored = (
                await db.execute(
                    text("""SELECT i.milestone_id,
                        (SELECT array_agg(label_id) FROM issue_sub_project_labels WHERE issue_id=i.id) AS subs,
                        (SELECT array_agg(label_id) FROM issue_labels WHERE issue_id=i.id) AS labels
                        FROM issues i WHERE i.id=:id"""),
                    {"id": self.issue["id"]},
                )
            ).one()
            self.assertEqual(tuple(stored), (milestone["id"], [sub["id"]], [label["id"]]))
            await db.execute(
                text("UPDATE workspace_members SET role='MEMBER' WHERE workspace_id=:w AND user_id=:u"),
                {"w": self.workspace, "u": self.user["id"]},
            )
            await db.commit()
        with self.assertRaises(ApiError) as raised:
            await create("create_label", name="Mobile", color="#123456", idempotencyKey="label-member")
        self.assertEqual(raised.exception.status_code, 403)
        # Project planning follows the team role, not the workspace role.
        # VI: Kế hoạch dự án theo vai trò team, không theo vai trò workspace.
        await create("create_milestone", projectId=self.project, title="Member milestone", idempotencyKey="ms-member")

    async def test_ui_map_over_mcp(self):
        # An agent proposes screens for a task, reads them back and withdraws one; a repository of
        # a project outside the connection's grant stays hidden (DTD-1106).
        # VI: Agent đề xuất màn hình cho task, đọc lại và rút một đề xuất; repository của dự án
        # VI: ngoài phạm vi kết nối vẫn bị ẩn (DTD-1106).
        repositories = {}
        async with self.factory() as db:
            for project in (self.project, self.other_project):
                repositories[project] = cuid()
                await db.execute(
                    text("""INSERT INTO project_repositories(id,workspace_id,project_id,name,repository_url,base_branch)
                    VALUES (:id,:w,:p,'web',:url,'main')"""),
                    {"id": repositories[project], "w": self.workspace, "p": project, "url": f"https://example.test/{project}.git"},
                )
            await db.commit()
        repository = repositories[self.project]
        self.assertIn("## B. Prototype for a task", (await self.call("get_ui_map_guide"))["guide"])
        screens = [
            {"key": "/issues", "name": "Issues", "html": '<a data-goto="/settings">Settings</a>'},
            {"key": "/settings", "name": "Settings", "html": "<h1>Settings</h1>"},
        ]
        proposed = await self.call(
            "upsert_ui_screens", repositoryId=repository, issueId=self.issue["identifier"],
            changeSummary="New settings link", screens=screens, idempotencyKey="ui-propose",
        )
        self.assertEqual({item["status"] for item in proposed["data"]["items"]}, {"PROPOSED"})
        replay = await self.call(
            "upsert_ui_screens", repositoryId=repository, issueId=self.issue["identifier"],
            changeSummary="New settings link", screens=screens, idempotencyKey="ui-propose",
        )
        self.assertEqual(replay["data"], proposed["data"])
        canvas = await self.call("get_ui_canvas", repositoryId=repository)
        by_key = {
            screen["key"]: screen for screen in canvas["screens"]
        }
        self.assertEqual(by_key["/issues"]["version"], 0)
        self.assertEqual(by_key["/issues"]["proposals"][0]["identifier"], self.issue["identifier"])
        revision = by_key["/issues"]["proposals"][0]["revisionId"]
        screen = await self.call("get_ui_screen", screenId=by_key["/issues"]["id"], revisionId=revision)
        self.assertEqual((screen["outline"], screen["links"]), ("[Link] Settings → /settings", ["/settings"]))
        self.assertNotIn("html", screen)
        both = await self.call("get_ui_screen", screenId=by_key["/issues"]["id"], revisionId=revision, view="both")
        self.assertEqual(both["html"], screens[0]["html"])
        report = await self.call("check_ui_screens", repositoryId=repository, issueId=self.issue["identifier"])
        self.assertEqual(sorted(report["checked"]), ["/issues", "/settings"])
        self.assertIn(("/issues", "spec_purpose"), {(f["screen"], f["code"]) for f in report["findings"]})
        self.assertEqual(report["errors"], 0)
        history = await self.call("list_ui_screen_revisions", screenId=by_key["/issues"]["id"])
        self.assertEqual([item["status"] for item in history["items"]], ["PROPOSED"])
        kit = await self.call(
            "set_ui_kit", repositoryId=repository, head="<style>.x{}</style>", expectedVersion=0, idempotencyKey="ui-kit-write"
        )
        self.assertEqual(kit["data"]["version"], 1)
        self.assertEqual((await self.call("get_ui_kit", repositoryId=repository))["head"], "<style>.x{}</style>")
        with self.assertRaises(ApiError) as stale:
            await self.call("set_ui_kit", repositoryId=repository, head="y", expectedVersion=0, idempotencyKey="ui-kit-stale")
        self.assertEqual((stale.exception.status_code, stale.exception.details["currentVersion"]), (409, 1))
        async def write_flow(**arguments):
            # `name` is a tool argument here, so it cannot go through self.call(name, ...).
            # VI: `name` là tham số của tool, nên không đi qua self.call(name, ...) được.
            return await self.application.call(self.principal, "upsert_ui_flow", arguments)

        flow = await write_flow(
            repositoryId=repository, key="settings", name="Open settings", expectedVersion=0,
            steps=[{"screen": "/issues", "action": "Click Settings"}, {"screen": "/settings", "action": "Read"}],
            idempotencyKey="ui-flow-create",
        )
        self.assertEqual(flow["data"]["version"], 1)
        self.assertEqual([f["key"] for f in (await self.call("get_ui_flows", repositoryId=repository))["items"]], ["settings"])
        with self.assertRaises(ApiError) as stale_flow:
            await write_flow(repositoryId=repository, key="settings", name="x", expectedVersion=0,
                             steps=[{"screen": "/issues", "action": "x"}], idempotencyKey="ui-flow-stale")
        self.assertEqual(stale_flow.exception.status_code, 409)
        await self.call("delete_ui_flow", repositoryId=repository, key="settings", idempotencyKey="ui-flow-delete")
        note = await self.call("add_ui_screen_comment", screenId=by_key["/issues"]["id"], body="Bigger title",
                               idempotencyKey="ui-comment-add")
        self.assertEqual([c["body"] for c in (await self.call("list_ui_screen_comments", screenId=by_key["/issues"]["id"]))["items"]],
                         ["Bigger title"])
        await self.call("resolve_ui_screen_comment", commentId=note["data"]["id"], idempotencyKey="ui-comment-resolve")
        self.assertEqual((await self.call("list_ui_screen_comments", screenId=by_key["/issues"]["id"]))["items"], [])
        placed = await self.call("move_ui_screens", repositoryId=repository, idempotencyKey="ui-move-many",
                                 positions=[{"screenId": by_key["/issues"]["id"], "x": 40, "y": 80}])
        self.assertEqual(placed["data"]["moved"], 1)
        discarded = await self.call("discard_ui_proposal", revisionId=revision, idempotencyKey="ui-discard")
        self.assertTrue(discarded["data"]["screenRemoved"])
        for name, arguments in [
            ("get_ui_canvas", {"repositoryId": repositories[self.other_project]}),
            ("upsert_ui_screens", {"repositoryId": repositories[self.other_project], "screens": screens, "idempotencyKey": "ui-other"}),
        ]:
            with self.subTest(name=name), self.assertRaises(ApiError) as raised:
                await self.call(name, **arguments)
            self.assertEqual(raised.exception.status_code, 404)

    async def test_transactional_outbox_failure_retry_and_success(self):
        from unittest.mock import AsyncMock, patch

        from app.modules.notifications.outbox import process_one

        async with self.factory() as db:
            identifier = cuid()
            await db.execute(
                text(
                    "INSERT INTO notification_outbox (id,workspace_id,payload) VALUES (:id,:workspace,'{}'::jsonb)"
                ),
                {"id": identifier, "workspace": self.workspace},
            )
            await db.commit()
        with patch(
            "app.modules.notifications.outbox.deliver",
            AsyncMock(side_effect=RuntimeError("temporary")),
        ):
            self.assertTrue(await process_one(self.factory, identifier))
        async with self.factory() as db:
            row = (
                (
                    await db.execute(
                        text("SELECT * FROM notification_outbox WHERE id=:id"),
                        {"id": identifier},
                    )
                )
                .mappings()
                .one()
            )
            self.assertIsNone(row["delivered_at"])
            self.assertEqual(row["attempts"], 1)
            await db.execute(
                text("UPDATE notification_outbox SET available_at=:now WHERE id=:id"),
                {"id": identifier, "now": utcnow()},
            )
            await db.commit()
        with patch("app.modules.notifications.outbox.deliver", AsyncMock()):
            self.assertTrue(await process_one(self.factory, identifier))
        async with self.factory() as db:
            row = (
                (
                    await db.execute(
                        text("SELECT * FROM notification_outbox WHERE id=:id"),
                        {"id": identifier},
                    )
                )
                .mappings()
                .one()
            )
            self.assertIsNotNone(row["delivered_at"])
            self.assertEqual(row["payload"], {})

    async def test_large_search_and_web_document_isolation(self):
        from app.modules.work_items.documents_api import list_documents

        async with self.factory() as db:
            await db.execute(
                text("""INSERT INTO issues (id,workspace_id,team_id,status_id,project_id,identifier,number,title,creator_id,created_at,updated_at)
                SELECT :prefix||n,:workspace,:team,:status,:project,:prefix||'-'||n,1000+n,'Bulk issue '||n,:user,:now,:now
                FROM generate_series(1,1000) n"""),
                {
                    "prefix": cuid(),
                    "workspace": self.workspace,
                    "team": self.team,
                    "status": self.status,
                    "project": self.project,
                    "user": self.user["id"],
                    "now": utcnow(),
                },
            )
            private_doc = cuid()
            await db.execute(
                text("""INSERT INTO documents (id,workspace_id,team_id,title,content,created_by,updated_by,created_at,updated_at)
                VALUES (:id,:workspace,:team,'Private','Never expose',:user,:user,:now,:now)"""),
                {
                    "id": private_doc,
                    "workspace": self.workspace,
                    "team": self.private_team,
                    "user": self.user["id"],
                    "now": utcnow(),
                },
            )
            await db.commit()
            documents = await list_documents(self.workspace, None, self.user, db)
            self.assertNotIn(private_doc, [item["id"] for item in documents["data"]])
        identifiers, cursor = set(), None
        for _ in range(11):
            page = await self.call(
                "search_issues", projectId=self.project, limit=100, cursor=cursor
            )
            for item in page["items"]:
                self.assertNotIn(item["id"], identifiers)
                identifiers.add(item["id"])
            cursor = page["nextCursor"]
            if not cursor:
                break
        self.assertEqual(len(identifiers), 1001)

    async def test_team_membership_routes_revoke_mcp_access(self):
        from app.modules.teams.api import (
            TeamMemberRoleInput,
            remove_member,
            update_member,
        )

        async with self.factory() as db:
            result = await update_member(
                self.team,
                self.user["id"],
                TeamMemberRoleInput(role="MEMBER"),
                self.workspace,
                self.user,
                db,
            )
            self.assertEqual(result["data"]["role"], "MEMBER")
            result = await remove_member(
                self.team, self.user["id"], self.workspace, self.user, db
            )
            self.assertTrue(result["data"]["removed"])
        with self.assertRaises(ApiError):
            await self.call("get_issue", issueId=self.issue["id"])

    async def test_attachment_authorization_before_storage_and_chunks(self):
        from unittest.mock import AsyncMock, patch

        allowed, denied = cuid(), cuid()
        async with self.factory() as db:
            for identifier, issue in [
                (allowed, self.issue),
                (denied, self.other_issue),
            ]:
                await db.execute(
                    text("""INSERT INTO attachments (id,workspace_id,uploaded_by,entity_type,entity_id,object_key,filename,mime_type,size,created_at)
                    VALUES (:id,:workspace,:user,'issue',:issue,:id,'debug.log','text/plain',12,:now)"""),
                    {
                        "id": identifier,
                        "workspace": self.workspace,
                        "user": self.user["id"],
                        "issue": issue["id"],
                        "now": utcnow(),
                    },
                )
            await db.commit()
        with patch(
            "app.storage.minio.MinioStorage.get",
            AsyncMock(return_value=b"one\ntwo\nthree"),
        ) as storage:
            with self.assertRaises(ApiError):
                await self.call("read_attachment_text", attachmentId=denied)
            storage.assert_not_called()
            result = await self.call(
                "read_attachment_text", attachmentId=allowed, limit=4
            )
            self.assertEqual(result["text"], "one\n")
            self.assertEqual(result["nextOffset"], 4)

    async def test_docx_attachment_text_is_extracted(self):
        # A DOCX attachment comes back as plain text; a broken one is refused, not decoded as bytes.
        # VI: File DOCX đính kèm được trả về dạng văn bản thuần; file hỏng bị từ chối.
        from io import BytesIO
        from unittest.mock import AsyncMock, patch
        from zipfile import ZipFile

        docx, broken = cuid(), cuid()
        async with self.factory() as db:
            for identifier in (docx, broken):
                await db.execute(
                    text("""INSERT INTO attachments (id,workspace_id,uploaded_by,entity_type,entity_id,object_key,filename,mime_type,size,created_at)
                    VALUES (:id,:workspace,:user,'issue',:issue,:id,'Quy-dinh.docx',:mime,64,:now)"""),
                    {
                        "id": identifier,
                        "workspace": self.workspace,
                        "user": self.user["id"],
                        "issue": self.issue["id"],
                        "mime": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                        "now": utcnow(),
                    },
                )
            await db.commit()
        archive = BytesIO()
        with ZipFile(archive, "w") as book:
            book.writestr(
                "[Content_Types].xml",
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
            )
            book.writestr(
                "_rels/.rels",
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
            )
            book.writestr(
                "word/document.xml",
                '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
                "<w:p><w:r><w:t>Quy định BEC</w:t></w:r></w:p><w:p><w:r><w:t>Điều 1</w:t></w:r></w:p>"
                "</w:body></w:document>",
            )
        with patch(
            "app.storage.minio.MinioStorage.get",
            AsyncMock(side_effect=[archive.getvalue(), b"not a zip"]),
        ):
            result = await self.call("read_attachment_text", attachmentId=docx)
            self.assertEqual(result["text"].split(), ["Quy", "định", "BEC", "Điều", "1"])
            self.assertIsNone(result["nextOffset"])
            with self.assertRaises(ApiError):
                await self.call("read_attachment_text", attachmentId=broken)

    async def test_xlsx_and_pdf_attachment_text_is_extracted(self):
        # XLSX comes back one section per sheet; PDF one marker per page; a PDF without a text
        # layer (a scan) is refused rather than returned empty.
        # VI: XLSX trả về mỗi sheet một phần; PDF mỗi trang một dấu trang; PDF không có lớp
        # VI: văn bản (bản scan) bị từ chối thay vì trả về rỗng.
        from io import BytesIO
        from unittest.mock import AsyncMock, patch
        from zipfile import ZipFile

        def pdf(content: bytes) -> bytes:
            objects = [
                b"<< /Type /Catalog /Pages 2 0 R >>",
                b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
                b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
                b"<< /Length %d >>\nstream\n%s\nendstream" % (len(content), content),
                b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
            ]
            out, offsets = bytearray(b"%PDF-1.4\n"), []
            for number, body in enumerate(objects, 1):
                offsets.append(len(out))
                out += b"%d 0 obj\n%s\nendobj\n" % (number, body)
            xref = len(out)
            out += b"xref\n0 6\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % o for o in offsets)
            out += b"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % xref
            return bytes(out)

        main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
        book = BytesIO()
        with ZipFile(book, "w") as archive:
            archive.writestr(
                "xl/workbook.xml",
                f'<workbook xmlns="{main}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                '<sheets><sheet name="Plan" sheetId="1" r:id="rId1"/></sheets></workbook>',
            )
            archive.writestr(
                "xl/_rels/workbook.xml.rels",
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
            )
            archive.writestr(
                "xl/worksheets/sheet1.xml",
                f'<worksheet xmlns="{main}"><sheetData><row r="1">'
                '<c r="A1" t="inlineStr"><is><t>Task</t></is></c><c r="B1"><v>3</v></c>'
                "</row></sheetData></worksheet>",
            )
        files = {
            "plan.xlsx": ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", book.getvalue()),
            "rule.pdf": ("application/pdf", pdf(b"BT /F1 12 Tf 10 50 Td (Quy dinh BEC) Tj ET")),
            "scan.pdf": ("application/octet-stream", pdf(b"")),
        }
        ids = {name: cuid() for name in files}
        async with self.factory() as db:
            for name, (mime, body) in files.items():
                await db.execute(
                    text("""INSERT INTO attachments (id,workspace_id,uploaded_by,entity_type,entity_id,object_key,filename,mime_type,size,created_at)
                    VALUES (:id,:workspace,:user,'issue',:issue,:id,:name,:mime,:size,:now)"""),
                    {
                        "id": ids[name],
                        "workspace": self.workspace,
                        "user": self.user["id"],
                        "issue": self.issue["id"],
                        "name": name,
                        "mime": mime,
                        "size": len(body),
                        "now": utcnow(),
                    },
                )
            await db.commit()
        with patch(
            "app.storage.minio.MinioStorage.get",
            AsyncMock(side_effect=[body for _, body in files.values()]),
        ):
            sheet = await self.call("read_attachment_text", attachmentId=ids["plan.xlsx"])
            self.assertEqual(sheet["text"], "## Plan\nTask | 3")
            page = await self.call("read_attachment_text", attachmentId=ids["rule.pdf"])
            self.assertEqual(page["text"].splitlines(), ["--- Page 1 ---", "Quy dinh BEC"])
            with self.assertRaises(ApiError) as scan:
                await self.call("read_attachment_text", attachmentId=ids["scan.pdf"])
            self.assertIn("no text layer", scan.exception.message)

    async def test_image_attachment_reader_checks_access_type_and_size(self):
        from unittest.mock import AsyncMock, patch

        image, denied, text_file, huge = cuid(), cuid(), cuid(), cuid()
        async with self.factory() as db:
            for identifier, issue, mime, size in [
                (image, self.issue, "image/png", 4),
                (denied, self.other_issue, "image/png", 4),
                (text_file, self.issue, "text/plain", 4),
                (huge, self.issue, "image/png", 5 * 1048576 + 1),
            ]:
                await db.execute(
                    text("""INSERT INTO attachments (id,workspace_id,uploaded_by,entity_type,entity_id,object_key,filename,mime_type,size,created_at)
                    VALUES (:id,:workspace,:user,'issue',:issue,:id,'shot.png',:mime,:size,:now)"""),
                    {
                        "id": identifier,
                        "workspace": self.workspace,
                        "user": self.user["id"],
                        "issue": issue["id"],
                        "mime": mime,
                        "size": size,
                        "now": utcnow(),
                    },
                )
            await db.commit()
        with patch(
            "app.storage.minio.MinioStorage.get",
            AsyncMock(return_value=b"\x89PNG"),
        ) as storage:
            for blocked in (denied, text_file, huge):
                with self.assertRaises(ApiError):
                    await self.call("read_attachment_image", attachmentId=blocked)
            storage.assert_not_called()
            result = await self.call("read_attachment_image", attachmentId=image)
            self.assertEqual(result["mimeType"], "image/png")
            self.assertEqual(result["imageBase64"], "iVBORw==")

    async def test_issue_writes_accept_plans_and_return_planning_warnings(self):
        # Agents set the whole plan through MCP; warnings come back on every issue write and in
        # the issue context, and never block the write.
        # VI: Agent đặt toàn bộ kế hoạch qua MCP; cảnh báo trả về ở mọi thao tác ghi issue và
        # VI: trong context của issue, và không bao giờ chặn thao tác ghi.
        created = (
            await self.call(
                "create_issue",
                teamId=self.team,
                projectId=self.project,
                statusId=self.status,
                title="Planned through MCP",
                idempotencyKey="planned-create",
            )
        )["data"]
        self.assertEqual(created["planningWarnings"], ["No due date: ask the requester for one and set dueDate."])
        started_status = await self._status("STARTED")
        moved = (
            await self.call(
                "transition_issue",
                issueId=created["id"],
                statusId=started_status,
                reason="Start without a plan",
                expectedVersion=created["version"],
                idempotencyKey="planned-start",
            )
        )["data"]
        self.assertEqual(moved["status"]["category"], "STARTED")
        self.assertTrue(any(w.startswith("Work has started without a plan") for w in moved["planningWarnings"]))
        planned = (
            await self.call(
                "update_issue",
                issueId=created["id"],
                startDate="2099-01-01",
                targetDate="2099-01-03",
                dueDate="2099-01-05",
                estimatedEffort=1.5,
                expectedVersion=moved["version"],
                idempotencyKey="planned-update",
            )
        )["data"]
        self.assertEqual((planned["estimatedEffort"], planned["planningWarnings"]), (1.5, []))
        context = await self.call("get_issue_context", issueId=created["identifier"])
        self.assertEqual(context["planning"]["estimatedEffort"], 1.5)
        self.assertEqual((context["planning"]["effortUnit"], context["planning"]["warnings"]), ("man-days", []))
        with self.assertRaises(ApiError):
            await self.call(
                "update_issue",
                issueId=created["id"],
                estimatedEffort=-1,
                expectedVersion=planned["version"],
                idempotencyKey="planned-negative",
            )

    async def _status(self, category):
        async with self.factory() as db:
            return (
                await db.execute(
                    text("SELECT id FROM issue_statuses WHERE workspace_id=:workspace AND category=:category LIMIT 1"),
                    {"workspace": self.workspace, "category": category},
                )
            ).scalar_one()

    async def test_lean_results_status_names_edits_and_schema_errors(self):
        # Token savings: short write results, project documents only on request, status by
        # name, document edits instead of full content, and schema errors that name the field.
        # VI: Tiết kiệm token: kết quả ghi ngắn, tài liệu dự án chỉ khi yêu cầu, trạng thái theo
        # VI: tên, sửa tài liệu theo đoạn thay vì gửi cả bài, và lỗi tham số nêu rõ trường.
        moved = (
            await self.call(
                "transition_issue",
                issueId=self.issue["id"],
                status="  in PROGRESS ",
                reason="Start by name",
                expectedVersion=self.issue["version"],
                idempotencyKey="lean-status-name",
            )
        )["data"]
        self.assertEqual(moved["status"]["name"], "In Progress")
        self.assertNotIn("description", moved)
        self.assertLessEqual(
            set(moved),
            {"id", "identifier", "title", "version", "status", "startDate", "targetDate",
             "dueDate", "estimatedEffort", "actualEffort", "planningWarnings"},
        )
        with self.assertRaises(ApiError) as unknown:
            await self.call(
                "transition_issue",
                issueId=self.issue["id"],
                status="No such status",
                reason="Unknown status",
                expectedVersion=moved["version"],
                idempotencyKey="lean-status-unknown",
            )
        self.assertIn("In Progress", unknown.exception.message)
        updated = (
            await self.call(
                "update_issue",
                issueId=self.issue["id"],
                priority="HIGH",
                assigneeId=self.user["id"],
                description="Long text the agent already has",
                expectedVersion=moved["version"],
                idempotencyKey="lean-update",
            )
        )["data"]
        self.assertEqual((updated["priority"], updated["assignee"]["id"]), ("HIGH", self.user["id"]))
        self.assertNotIn("description", updated)
        comment = (
            await self.call(
                "add_comment", issueId=self.issue["id"], content="Lean comment", idempotencyKey="lean-comment"
            )
        )["data"]
        self.assertEqual(set(comment), {"id", "issueId", "parentCommentId", "version", "createdAt"})

        context = await self.call("get_issue_context", issueId=self.issue["id"])
        self.assertNotIn("projectDocuments", context)
        created = await self.call(
            "create_document", projectId=self.project, title="Lean spec",
            content="# Spec\n\nOld rule.\n\nKeep me.", idempotencyKey="lean-doc",
        )
        document = created["data"]
        listed = await self.call("get_issue_context", issueId=self.issue["id"], includeProjectDocuments=True)
        self.assertIn(
            {"id": document["id"], "title": "Lean spec"},
            [{key: item[key] for key in ("id", "title")} for item in listed["projectDocuments"]["items"]],
        )
        self.assertNotIn("excerpt", listed["projectDocuments"]["items"][0])
        edited = await self.call(
            "update_document", documentId=document["id"], expectedVersion=document["version"],
            edits=[{"oldText": "Old rule.", "newText": "New rule."}], idempotencyKey="lean-edit",
        )
        # Document writes return version, length and outline instead of the text (DTD-777).
        # VI: Ghi tài liệu trả version, độ dài và mục lục thay cho văn bản (DTD-777).
        self.assertNotIn("content", document)
        self.assertNotIn("content", edited["data"])
        self.assertEqual(edited["data"]["outline"], [{"level": 1, "title": "Spec", "line": 1}])
        self.assertEqual(edited["data"]["length"], len("# Spec\n\nNew rule.\n\nKeep me."))
        full = await self.call("get_document", documentId=document["id"])
        self.assertEqual(full["content"], "# Spec\n\nNew rule.\n\nKeep me.")
        self.assertEqual(full["length"], len(full["content"]))
        toc = await self.call("get_document", documentId=document["id"], outline=True)
        self.assertNotIn("content", toc)
        self.assertEqual(toc["outline"], [{"level": 1, "title": "Spec", "line": 1, "offset": 0, "length": full["length"]}])
        self.assertEqual(toc["version"], edited["data"]["version"])
        part = await self.call("get_document", documentId=document["id"], section="spec", offset=8, limit=9)
        self.assertEqual((part["content"], part["nextOffset"]), ("New rule.", 17))
        with self.assertRaises(ApiError) as unknown_section:
            await self.call("get_document", documentId=document["id"], section="Missing")
        self.assertEqual(unknown_section.exception.status_code, 404)
        with self.assertRaises(ApiError):
            await self.call("get_document", documentId=document["id"], outline=True, section="Spec")
        for edits, key in (
            ([{"oldText": "Missing", "newText": "x"}], "lean-edit-missing"),
            ([{"oldText": "e", "newText": "x"}], "lean-edit-ambiguous"),
        ):
            with self.assertRaises(ApiError) as failed:
                await self.call(
                    "update_document", documentId=document["id"], expectedVersion=edited["data"]["version"],
                    edits=edits, idempotencyKey=key,
                )
            self.assertEqual(failed.exception.status_code, 409)
        with self.assertRaises(ApiError) as wrong:
            await self.call("get_issue", issue=self.issue["id"])
        self.assertIn("issueId: Field required", wrong.exception.message)
        self.assertIn("issue: Extra inputs are not permitted", wrong.exception.message)
        async with self.factory() as db:
            sizes = (
                await db.execute(
                    text("""SELECT metadata->>'resultBytes' FROM audit_logs WHERE workspace_id=:workspace
                    AND action='mcp.get_issue_context.succeeded'"""),
                    {"workspace": self.workspace},
                )
            ).scalars().all()
        self.assertTrue(sizes and all(int(size) > 0 for size in sizes))

    async def test_feature_doc_edits_update_an_existing_document(self):
        with self.assertRaises(ApiError) as missing:
            await self.call(
                "upsert_feature_doc", issueId=self.issue["id"], module="Docs", feature="Edits", docType="FDS",
                edits=[{"oldText": "a", "newText": "b"}], changeSummary="Edit before create.",
                idempotencyKey="feature-edit-missing",
            )
        self.assertEqual(missing.exception.status_code, 404)
        await self.call(
            "upsert_feature_doc", issueId=self.issue["id"], module="Docs", feature="Edits", docType="FDS",
            content="# FDS\n\nRule one.", changeSummary="Create.", idempotencyKey="feature-edit-create",
        )
        updated = (
            await self.call(
                "upsert_feature_doc", issueId=self.issue["id"], module="Docs", feature="Edits", docType="FDS",
                edits=[{"oldText": "Rule one.", "newText": "Rule two."}], changeSummary="Second rule.",
                idempotencyKey="feature-edit-update",
            )
        )["data"]
        document = await self.call("get_document", documentId=updated["id"])
        self.assertIn("Rule two.", document["content"])
        self.assertNotIn("Rule one.", document["content"])
        self.assertTrue(updated["url"].endswith(f"/documents/{updated['id']}"))
        self.assertIn("Second rule.", document["content"])

    async def test_client_argument_mistakes_succeed_or_explain(self):
        # Measured client mistakes (DTD-776): limits above the maximum, alias names, a dummy
        # argument, create_issue without statusId and a stale expectedVersion.
        # VI: Các lỗi client đã đo (DTD-776): limit vượt mức, tên alias, tham số giả,
        # VI: create_issue thiếu statusId và expectedVersion cũ.
        context = await self.call("get_issue_context", identifier=self.issue["identifier"], limit=50)
        self.assertEqual(context["issue"]["id"], self.issue["id"])
        self.assertEqual(
            (await self.call("get_issue", issueKey=self.issue["identifier"]))["id"], self.issue["id"]
        )
        access = await self.call("get_my_access", random_string="x")
        self.assertIn("scopes", access)
        self.assertEqual(access["userId"], self.principal.user["id"])
        self.assertTrue(access["userName"])
        with self.assertRaises(ApiError) as low:
            await self.call("get_issue_context", issueId=self.issue["id"], limit=0)
        self.assertEqual(low.exception.status_code, 400)
        with self.assertRaises(ApiError) as clash:
            await self.call("get_issue", issueId=self.issue["id"], identifier="DTD-0")
        self.assertIn("identifier: Extra inputs are not permitted", clash.exception.message)
        comment = (
            await self.call(
                "add_comment", issueKey=self.issue["identifier"], body="Body alias",
                idempotencyKey="alias-comment-key",
            )
        )["data"]
        self.assertEqual(comment["issueId"], self.issue["id"])

        created = (
            await self.call(
                "create_issue", teamId=self.team, projectId=self.project, title="No status given",
                idempotencyKey="no-status-key",
            )
        )["data"]
        async with self.factory() as db:
            web = (
                await create_issue(
                    CreateIssueInput(workspaceId=self.workspace, teamId=self.team, title="Web default"),
                    self.user,
                    db,
                )
            )["data"]
            await db.rollback()
        self.assertEqual(created["status"]["id"], web["statusId"])

        current = (await self.call("get_issue", issueId=self.issue["id"]))["version"]
        with self.assertRaises(ApiError) as stale:
            await self.call(
                "update_issue", issueId=self.issue["id"], expectedVersion=current + 5,
                title="Stale title", idempotencyKey="stale-version-key",
            )
        self.assertEqual(stale.exception.status_code, 409)
        self.assertEqual(stale.exception.details, {"currentVersion": current})
        self.assertIn(f"currentVersion is {current}", stale.exception.message)

    async def test_handler_validation_errors_and_outcomes(self):
        # Edits that push content past the document limit fail in the handler's own input
        # model: that is a 400 with the field name, not a 500.
        # VI: Edits làm nội dung vượt giới hạn tài liệu bị model input của handler từ chối: đó
        # VI: là 400 nêu tên trường, không phải 500.
        document = (
            await self.call(
                "create_document", projectId=self.project, title="Large",
                content="start " + "x" * 99_980, idempotencyKey="large-doc-key",
            )
        )["data"]
        with self.assertRaises(ApiError) as large:
            await self.call(
                "update_document", documentId=document["id"], expectedVersion=document["version"],
                edits=[{"oldText": "start", "newText": "y" * 50}], idempotencyKey="large-edit-key",
            )
        self.assertEqual(large.exception.status_code, 400)
        self.assertIn("content: String should have at most 100000 characters", large.exception.message)
        with self.assertRaises(ApiError) as missing:
            await self.call(
                "upsert_feature_doc", issueId=self.issue["id"], module="Docs", feature="Outcome",
                docType="TDS", edits=[{"oldText": "a", "newText": "b"}], changeSummary="Edit first.",
                idempotencyKey="outcome-missing-key",
            )
        self.assertEqual(missing.exception.status_code, 404)
        with self.assertRaises(ApiError):
            await self.call("get_issue", issueId=self.other_issue["id"])
        async with self.factory() as db:
            actions = set(
                (
                    await db.execute(
                        text("SELECT action FROM audit_logs WHERE workspace_id=:workspace"),
                        {"workspace": self.workspace},
                    )
                ).scalars()
            )
        self.assertLessEqual(
            {"mcp.update_document.failed", "mcp.upsert_feature_doc.failed", "mcp.get_issue.denied"},
            actions,
        )

    async def test_document_writes_return_a_url_and_drafts_can_be_deleted(self):
        created = (
            await self.call(
                "create_document", projectId=self.project, title="Made by mistake",
                idempotencyKey="mistake-doc-key",
            )
        )["data"]
        async with self.factory() as db:
            slug = (
                await db.execute(text("SELECT slug FROM workspaces WHERE id=:id"), {"id": self.workspace})
            ).scalar_one()
        self.assertEqual(created["url"], f"{self.settings.app_url}/{slug}/documents/{created['id']}")
        updated = (
            await self.call(
                "update_document", documentId=created["id"], expectedVersion=created["version"],
                title="Made by mistake again", idempotencyKey="mistake-doc-update",
            )
        )["data"]
        self.assertEqual(updated["url"], created["url"])

        # A stale version is refused with the current one; the right one archives the draft.
        # VI: Version cũ bị từ chối kèm version hiện tại; version đúng thì lưu trữ bản nháp.
        with self.assertRaises(ApiError) as stale:
            await self.call(
                "delete_document", documentId=created["id"], expectedVersion=created["version"],
                idempotencyKey="delete-stale-key",
            )
        self.assertEqual(stale.exception.status_code, 409)
        self.assertEqual(stale.exception.details, {"currentVersion": updated["version"]})
        deleted = (
            await self.call(
                "delete_document", documentId=created["id"], expectedVersion=updated["version"],
                idempotencyKey="delete-draft-key",
            )
        )["data"]
        self.assertEqual(deleted, {"id": created["id"], "archived": True})
        with self.assertRaises(ApiError) as gone:
            await self.call("get_document", documentId=created["id"])
        self.assertEqual(gone.exception.status_code, 404)
        async with self.factory() as db:
            archived = (
                await db.execute(text("SELECT archived_at FROM documents WHERE id=:id"), {"id": created["id"]})
            ).scalar_one()
        self.assertIsNotNone(archived)

        # Approved documents are a person's call.
        # VI: Tài liệu đã duyệt do người quyết định.
        approved = (
            await self.call(
                "create_document", projectId=self.project, title="Approved spec",
                idempotencyKey="approved-doc-key",
            )
        )["data"]
        async with self.factory() as db:
            version = (
                await db.execute(
                    text("UPDATE documents SET status='APPROVED' WHERE id=:id RETURNING version"),
                    {"id": approved["id"]},
                )
            ).scalar_one()
            await db.commit()
        with self.assertRaises(ApiError) as refused:
            await self.call(
                "delete_document", documentId=approved["id"], expectedVersion=version,
                idempotencyKey="delete-approved-key",
            )
        self.assertEqual(refused.exception.status_code, 409)
        self.assertIn("Only Draft documents", refused.exception.message)

    async def test_documents_accept_an_issue_with_its_project(self):
        both = (
            await self.call(
                "create_document", projectId=self.project, issueId=self.issue["id"], title="Both targets",
                idempotencyKey="both-targets-key",
            )
        )["data"]
        linked = await self.call("search_documents", issueId=self.issue["id"])
        self.assertIn(both["id"], [item["id"] for item in linked["items"]])
        plain = (
            await self.call("create_document", projectId=self.project, title="Plain", idempotencyKey="plain-doc-key")
        )["data"]
        await self.call(
            "link_document", documentId=plain["id"], projectId=self.project, issueId=self.issue["id"],
            idempotencyKey="link-both-key",
        )
        linked = await self.call("search_documents", issueId=self.issue["id"])
        self.assertIn(plain["id"], [item["id"] for item in linked["items"]])
        with self.assertRaises(ApiError) as neither:
            await self.call("link_document", documentId=plain["id"], idempotencyKey="link-none-key")
        self.assertEqual(neither.exception.status_code, 400)
        # The issue's project differs from projectId: rejected, nothing is linked.
        # VI: Project của issue khác projectId: bị từ chối, không liên kết gì.
        async with self.factory() as db:
            wide = await create(
                db, self.workspace, self.user, ConnectionInput(name="All projects", scopes=sorted(ALL_SCOPES))
            )
            wide_principal = await authenticate(db, wide["token"])
            await db.commit()
        with self.assertRaises(ApiError) as mismatch:
            await self.application.call(
                wide_principal, "link_document",
                {
                    "documentId": plain["id"], "projectId": self.other_project, "issueId": self.issue["id"],
                    "idempotencyKey": "link-mismatch-key",
                },
            )
        self.assertEqual(mismatch.exception.status_code, 400)
        self.assertIn("The issue is not in projectId", mismatch.exception.message)

    async def test_start_and_finish_issue_in_one_call_each(self):
        # Each call writes the schedule or actual effort, the comment and the status together;
        # a failing part (unknown status) writes nothing.
        # VI: Mỗi lời gọi ghi lịch hoặc effort thực tế, comment và trạng thái cùng lúc; một phần
        # VI: lỗi (trạng thái lạ) thì không ghi gì.
        with self.assertRaises(ApiError):
            await self.call(
                "start_issue", issueId=self.issue["id"], expectedVersion=self.issue["version"],
                plan="Never posted", status="No such status", idempotencyKey="start-unknown",
            )
        started = (
            await self.call(
                "start_issue", issueId=self.issue["identifier"], expectedVersion=self.issue["version"],
                plan="Plan: fix it in 1 man-day.", startDate="2099-01-01", targetDate="2099-01-02",
                dueDate="2099-01-03", estimatedEffort=1, idempotencyKey="start-ok",
            )
        )["data"]
        self.assertEqual(
            (started["status"]["name"], started["estimatedEffort"], started["planningWarnings"]),
            ("In Progress", 1, []),
        )
        self.assertNotIn("plan", started)
        finished = (
            await self.call(
                "finish_issue", issueId=self.issue["id"], expectedVersion=started["version"],
                result="Done: PR merged.", actualEffort=0.5, idempotencyKey="finish-ok",
            )
        )["data"]
        self.assertEqual((finished["status"]["name"], finished["actualEffort"]), ("Technical Review", 0.5))
        comments = (await self.call("list_comments", issueId=self.issue["id"]))["items"]
        contents = [comment["content"] for comment in comments]
        self.assertIn("Plan: fix it in 1 man-day.", contents)
        self.assertIn("Done: PR merged.", contents)
        self.assertNotIn("Never posted", contents)
        self.assertEqual({started["commentId"], finished["commentId"]} - {c["id"] for c in comments}, set())

    async def test_attachment_upload_url_is_scoped_single_use_and_rechecked(self):
        # The tool signs a URL for an issue in scope; posting a file there stores it once, as the
        # connection owner, and a revoked connection or forged/expired URL stores nothing.
        # VI: Tool ký URL cho issue trong phạm vi; gửi file vào đó lưu đúng một lần, người tải lên là
        # VI: chủ kết nối, còn kết nối bị thu hồi hoặc URL giả/hết hạn không lưu gì.
        from unittest.mock import AsyncMock, patch
        from urllib.parse import urlsplit

        from app.modules.mcp import uploads

        with self.assertRaises(ApiError):
            await self.call(
                "create_attachment_upload",
                issueId=self.other_issue["id"],
                filename="secret.png",
                idempotencyKey="upload-out-of-scope",
            )
        link = (
            await self.call(
                "create_attachment_upload",
                issueId=self.issue["identifier"],
                filename="shot.png",
                idempotencyKey="upload-in-scope",
            )
        )["data"]
        self.assertTrue(link["uploadUrl"].startswith(f"{self.settings.api_public_url}/mcp/uploads/"))
        self.assertIn(link["uploadUrl"], link["curl"])
        path = urlsplit(link["uploadUrl"]).path
        host = create_app(self.settings)
        host.state.session_factory = self.factory
        files = {"file": ("ignored.html", b"\x89PNG", "text/html")}
        with patch("app.storage.minio.MinioStorage.put", AsyncMock()) as storage:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=host), base_url="http://testserver"
            ) as client:
                first = await client.post(path, files=files)
                self.assertEqual(first.status_code, 200, first.text)
                attachment = first.json()["data"]
                self.assertEqual(attachment["entityId"], self.issue["id"])
                self.assertEqual(attachment["filename"], "shot.png")
                self.assertEqual(attachment["mimeType"], "image/png")
                self.assertEqual(attachment["uploadedById"], self.user["id"])
                again = await client.post(path, files=files)
                self.assertEqual(again.json()["data"]["id"], attachment["id"])
                self.assertEqual(storage.await_count, 1)

                forged = await client.post(path[:-2] + "xx", files=files)
                self.assertEqual(forged.status_code, 401)
                with patch.object(uploads, "UPLOAD_TTL", timedelta(seconds=-1)):
                    expired = uploads.upload_link(self.settings, self.principal, self.issue, "late.png")
                response = await client.post(urlsplit(expired["uploadUrl"]).path, files=files)
                self.assertEqual(response.status_code, 401)

                fresh = uploads.upload_link(self.settings, self.principal, self.issue, "after.png")
                async with self.factory() as db:
                    await revoke(db, self.workspace, self.user, self.connection["id"])
                response = await client.post(urlsplit(fresh["uploadUrl"]).path, files=files)
                self.assertEqual(response.status_code, 401)
                self.assertEqual(storage.await_count, 1)
        async with self.factory() as db:
            stored = (
                await db.execute(
                    text("SELECT COUNT(*) FROM attachments WHERE entity_id=:id"),
                    {"id": self.issue["id"]},
                )
            ).scalar_one()
            audited = (
                await db.execute(
                    text("""SELECT COUNT(*) FROM audit_logs WHERE workspace_id=:workspace
                    AND action='mcp.upload_attachment.succeeded'"""),
                    {"workspace": self.workspace},
                )
            ).scalar_one()
        self.assertEqual((stored, audited), (1, 1))

    async def test_delete_attachment_checks_scope_and_uploader(self):
        # Out-of-scope files are a 404; a member deletes only their own upload, an owner any
        # upload; the row, its stored object and an audit entry go together, and a retry replays.
        # VI: Tệp ngoài phạm vi trả 404; thành viên chỉ xoá tệp mình tải lên, owner xoá được mọi
        # VI: tệp; dòng, object trong kho và bản ghi audit đi cùng nhau, gọi lại thì trả kết quả cũ.
        from unittest.mock import AsyncMock, patch

        other_user = cuid()
        files = {}
        async with self.factory() as db:
            now = utcnow()
            await db.execute(
                text("""INSERT INTO users (id,name,email,status,created_at,updated_at)
                VALUES (:id,'Other',:email,'ACTIVE',:now,:now)"""),
                {"id": other_user, "email": f"{other_user}@example.test", "now": now},
            )
            for name, issue, uploader in [
                ("mine", self.issue, self.user["id"]),
                ("theirs", self.issue, other_user),
                ("hidden", self.other_issue, self.user["id"]),
            ]:
                files[name] = cuid()
                await db.execute(
                    text("""INSERT INTO attachments (id,workspace_id,uploaded_by,entity_type,entity_id,
                    object_key,filename,mime_type,size,created_at)
                    VALUES (:id,:workspace,:uploader,'issue',:issue,:key,:name,'text/plain',1,:now)"""),
                    {"id": files[name], "workspace": self.workspace, "uploader": uploader,
                     "issue": issue["id"], "key": f"key-{files[name]}", "name": f"{name}.txt", "now": now},
                )
            await db.execute(
                text("UPDATE workspace_members SET role='MEMBER' WHERE workspace_id=:w AND user_id=:u"),
                {"w": self.workspace, "u": self.user["id"]},
            )
            await db.commit()
        with patch("app.storage.minio.MinioStorage.delete", AsyncMock()) as storage:
            for name, status in [("hidden", 404), ("theirs", 403)]:
                with self.assertRaises(ApiError) as raised:
                    await self.call("delete_attachment", attachmentId=files[name], idempotencyKey=f"delete-{name}")
                self.assertEqual(raised.exception.status_code, status)
            deleted = await self.call("delete_attachment", attachmentId=files["mine"], idempotencyKey="delete-mine")
            self.assertEqual(deleted["data"], {"id": files["mine"], "filename": "mine.txt", "deleted": True})
            again = await self.call("delete_attachment", attachmentId=files["mine"], idempotencyKey="delete-mine")
            self.assertEqual(again["data"], deleted["data"])
            async with self.factory() as db:
                await db.execute(
                    text("UPDATE workspace_members SET role='OWNER' WHERE workspace_id=:w AND user_id=:u"),
                    {"w": self.workspace, "u": self.user["id"]},
                )
                await db.commit()
            await self.call("delete_attachment", attachmentId=files["theirs"], idempotencyKey="delete-theirs-owner")
            self.assertEqual(
                [call.args[0] for call in storage.await_args_list],
                [f"key-{files['mine']}", f"key-{files['theirs']}"],
            )
        async with self.factory() as db:
            left = (
                await db.execute(text("SELECT id FROM attachments WHERE workspace_id=:w"), {"w": self.workspace})
            ).scalars().all()
            audited = (
                await db.execute(
                    text("SELECT COUNT(*) FROM audit_logs WHERE workspace_id=:w AND action='attachment.deleted'"),
                    {"w": self.workspace},
                )
            ).scalar_one()
            await db.execute(text("DELETE FROM users WHERE id=:id"), {"id": other_user})
            await db.commit()
        self.assertEqual((left, audited), ([files["hidden"]], 2))

    async def test_mutation_budget_replays_and_inactive_retention(self):
        from app.modules.mcp.maintenance import cleanup

        bounded = ToolApplication(
            self.factory, replace(self.settings, mcp_max_idempotency_keys=1)
        )
        args = {
            "issueId": self.issue["id"],
            "content": "One mutation",
            "idempotencyKey": "bounded-key",
        }
        result = await bounded.call(self.principal, "add_comment", args)
        self.assertEqual(
            await bounded.call(self.principal, "add_comment", args), result
        )
        with self.assertRaises(ApiError) as error:
            await bounded.call(
                self.principal,
                "add_comment",
                {**args, "idempotencyKey": "second-bounded-key"},
            )
        self.assertEqual(error.exception.status_code, 429)
        async with self.factory() as db:
            await db.execute(
                text("UPDATE mcp_connections SET expires_at=:expired WHERE id=:id"),
                {
                    "id": self.principal.connection_id,
                    "expired": utcnow() - timedelta(days=8),
                },
            )
            await db.commit()
        await cleanup(self.factory)
        async with self.factory() as db:
            count = (
                await db.execute(
                    text("SELECT COUNT(*) FROM mcp_requests WHERE connection_id=:id"),
                    {"id": self.principal.connection_id},
                )
            ).scalar_one()
            self.assertEqual(count, 0)
