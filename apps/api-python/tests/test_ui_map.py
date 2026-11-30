import asyncio
import base64
import json
import os
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import text

from app.core.clock import utcnow
from app.core.errors import ApiError
from app.core.identifiers import cuid
from app.modules.mcp.domain import Principal
from app.modules.mcp.policy import AccessPolicy
from app.modules.ui_map import service
from app.modules.ui_map.checks import check_screens
from app.modules.ui_map.contracts import (
    CommentInput,
    FlowInput,
    KitInput,
    UpsertScreensInput,
)
from app.modules.work_items.contracts import UpdateIssueInput
from app.modules.work_items.issues import update_issue
from tests.seeded_workspace import seeded_workspace


def test_links_come_from_data_goto_once_each():
    html = '<a data-goto="/issues">x</a><button DATA-GOTO=\'/issues/[id]\'>y</button><a data-goto="/issues">z</a>'
    assert service.screen_links(html) == ["/issues", "/issues/[id]"]


async def status(code, call):
    with pytest.raises(ApiError) as caught:
        await call
    assert caught.value.status_code == code, caught.value
    return caught.value


@pytest.mark.skipif(not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database not configured")
def test_ui_map_canvas_revisions_and_proposals():
    asyncio.run(verify())


async def verify():
    async with seeded_workspace() as (factory, workspace, member):
        async with factory() as db:
            seed, owner = await workspace(db)
            ws, team = seed["workspace_id"], seed["team_id"]
            viewer = await member(db, ws, team=None, name="Viewer")
            outsider = await member(db, ws, name="Outsider")
            await db.execute(text("INSERT INTO team_members(team_id,user_id,role) VALUES (:team,:user,'VIEWER')"), {"team": team, "user": viewer["id"]})
            now = utcnow()
            project, other, repo, issue, stray = cuid(), cuid(), cuid(), cuid(), cuid()
            for pid in (project, other):
                await db.execute(text("INSERT INTO projects(id,workspace_id,team_id,name,identifier,created_at,updated_at) VALUES (:id,:w,:t,:id,:id,:now,:now)"),
                                 {"id": pid, "w": ws, "t": team, "now": now})
            await db.execute(text("""INSERT INTO project_repositories(id,workspace_id,project_id,name,repository_url,base_branch)
                VALUES (:id,:w,:p,'web','https://example.test/web.git','main')"""), {"id": repo, "w": ws, "p": project})
            state = (await db.execute(text("SELECT id FROM issue_statuses WHERE workspace_id=:w LIMIT 1"), {"w": ws})).scalar_one()
            for number, (iid, pid) in enumerate(((issue, project), (stray, other)), 1):
                await db.execute(text("""INSERT INTO issues(id,workspace_id,team_id,status_id,identifier,number,title,project_id,creator_id,created_at,updated_at)
                    VALUES (:id,:w,:t,:s,:ident,:n,'Task',:p,:u,:now,:now)"""),
                                 {"id": iid, "w": ws, "t": team, "s": state, "ident": f"UIM-{number}", "n": number, "p": pid, "u": owner["id"], "now": now})

            def policy(user):
                return AccessPolicy(db, Principal("", ws, user, frozenset(), (), ()))

            lead = policy(owner)
            list_html = '<!doctype html><h1>Issues</h1><a data-goto="/issues/[id]">open</a>'
            write = UpsertScreensInput(repositoryId=repo, changeSummary="first", screens=[
                {"key": "/issues", "name": "Issues", "html": list_html,
                 "spec": {"purpose": "Find issues", "roles": ["Member"], "rules": [{"rule": "Archived issues are hidden", "where": "list"}]}},
                {"key": "/issues/[id]", "name": "Issue", "html": "<h1>Issue</h1>"},
            ])
            # Outsiders do not see the repository; a viewer reads but may not write.
            # VI: Người ngoài không thấy repository; viewer đọc được nhưng không được ghi.
            await status(404, service.canvas(policy(outsider), repo))
            await status(403, service.upsert_screens(policy(viewer), write))
            created = {r["key"]: r for r in await service.upsert_screens(lead, write)}
            assert {r["version"] for r in created.values()} == {1}
            board = await service.canvas(policy(viewer), repo)
            listing = next(s for s in board["screens"] if s["key"] == "/issues")
            assert listing["links"] == ["/issues/[id]"] and "html" not in listing
            assert {(s["x"], s["y"]) for s in board["screens"]} == {(0, 0), (360, 0)}

            # A direct write with a stale expectedVersion is refused; a fresh one becomes version 2.
            # VI: Ghi trực tiếp với expectedVersion cũ bị từ chối; bản đúng thành version 2.
            screen_id = created["/issues"]["id"]
            stale = UpsertScreensInput(repositoryId=repo, screens=[{"key": "/issues", "name": "Issues", "html": "<h1>v2</h1>", "expectedVersion": 0}])
            assert (await status(409, service.upsert_screens(lead, stale))).details["currentVersion"] == 1
            stale.screens[0].expectedVersion = 1
            assert (await service.upsert_screens(lead, stale))[0]["version"] == 2
            # A write without a spec keeps the screen's spec; the canvas shows its purpose.
            # VI: Lần ghi không gửi spec giữ spec của màn hình; canvas hiện mục đích.
            assert (await service.screen(lead, screen_id))["spec"]["rules"][0]["rule"] == "Archived issues are hidden"
            assert next(s for s in (await service.canvas(lead, repo))["screens"] if s["id"] == screen_id)["purpose"] == "Find issues"

            # A task proposes: the canvas keeps version 2 and shows the proposal; a second write
            # from the same task updates the same draft. A task of another project is refused.
            # VI: Task đề xuất: canvas giữ version 2 và hiện đề xuất; lần ghi thứ hai từ cùng task
            # VI: cập nhật cùng bản nháp. Task của dự án khác bị từ chối.
            draft = UpsertScreensInput(repositoryId=repo, issueId="UIM-1", screens=[
                {"key": "/issues", "name": "Issues", "html": "<h1>draft</h1>", "spec": {"purpose": "Find and filter issues"}},
                {"key": "/settings", "name": "Settings", "html": "<h1>new</h1>"},
            ])
            await status(400, service.upsert_screens(lead, draft.model_copy(update={"issueId": "UIM-2"})))
            first = {r["key"]: r for r in await service.upsert_screens(lead, draft)}
            again = {r["key"]: r for r in await service.upsert_screens(lead, draft)}
            assert first["/issues"]["revisionId"] == again["/issues"]["revisionId"]
            assert (await service.screen(lead, screen_id))["html"] == "<h1>v2</h1>"
            board = {s["key"]: s for s in (await service.canvas(lead, repo))["screens"]}
            assert board["/issues"]["proposals"][0]["identifier"] == "UIM-1" and board["/settings"]["version"] == 0
            proposal = first["/issues"]["revisionId"]
            assert (await service.screen(lead, screen_id, revision_id=proposal))["html"] == "<h1>draft</h1>"
            # The proposal carries its own spec; the screen keeps the current one until it is applied.
            # VI: Đề xuất mang spec riêng; màn hình giữ spec hiện tại cho tới khi áp dụng.
            assert (await service.screen(lead, screen_id, revision_id=proposal))["spec"]["purpose"] == "Find and filter issues"
            assert (await service.screen(lead, screen_id))["spec"]["purpose"] == "Find issues"

            # The screen moves on, so applying the proposal conflicts until it is proposed again.
            # VI: Màn hình đổi tiếp, nên áp dụng đề xuất bị xung đột cho tới khi đề xuất lại.
            stale.screens[0].expectedVersion = None
            await service.upsert_screens(lead, stale)
            await status(409, service.apply_proposal(lead, proposal))
            await service.upsert_screens(lead, draft)
            assert (await service.apply_proposal(lead, proposal))["version"] == 4
            await status(409, service.apply_proposal(lead, proposal))
            assert (await service.screen(lead, screen_id))["html"] == "<h1>draft</h1>"
            assert (await service.screen(lead, screen_id))["spec"]["purpose"] == "Find and filter issues"

            # Discarding the only proposal of a proposed-only screen removes the screen.
            # VI: Bỏ đề xuất duy nhất của màn hình chỉ có trong đề xuất thì xoá luôn màn hình.
            assert (await service.discard_proposal(lead, first["/settings"]["revisionId"]))["screenRemoved"] is True
            assert "/settings" not in {s["key"] for s in (await service.canvas(lead, repo))["screens"]}

            # Restore makes an old version the next one; history lists every version with its task.
            # VI: Khôi phục đưa version cũ thành version kế tiếp; lịch sử liệt kê mọi version kèm task.
            assert (await service.restore(lead, screen_id, 1))["version"] == 5
            assert (await service.screen(lead, screen_id))["html"] == list_html
            assert (await service.screen(lead, screen_id))["spec"]["purpose"] == "Find issues"
            assert next(s for s in (await service.canvas(lead, repo))["screens"] if s["id"] == screen_id)["links"] == ["/issues/[id]"]
            history = await service.revisions(lead, screen_id)
            assert [h["version"] for h in history] == [5, 4, 3, 2, 1]
            assert history[1]["issueIdentifier"] == "UIM-1" and history[0]["changeSummary"] == "Restored version 1"
            assert (await service.screen(lead, screen_id, version=4))["html"] == "<h1>draft</h1>"

            # Completing the task applies its proposals; one made against an older version stays
            # proposed and the task's list marks it as a conflict.
            # VI: Hoàn thành task thì áp dụng các đề xuất của nó; đề xuất dựa trên version cũ giữ
            # VI: nguyên và danh sách của task đánh dấu xung đột.
            detail = created["/issues/[id]"]["id"]
            await service.upsert_screens(lead, UpsertScreensInput(repositoryId=repo, issueId="UIM-1", screens=[
                {"key": "/issues", "name": "Issues", "html": "<h1>done</h1>"},
                {"key": "/issues/[id]", "name": "Issue", "html": "<h1>late</h1>"},
            ]))
            await service.upsert_screens(lead, UpsertScreensInput(repositoryId=repo, screens=[{"key": "/issues/[id]", "name": "Issue", "html": "<h1>moved</h1>"}]))
            listed = {p["key"]: p for p in await service.issue_proposals(policy(viewer), "UIM-1")}
            assert (listed["/issues"]["conflict"], listed["/issues/[id]"]["conflict"]) == (False, True)
            done = (await db.execute(text("SELECT id FROM issue_statuses WHERE workspace_id=:w AND (team_id=:t OR team_id IS NULL) AND category='COMPLETED' ORDER BY team_id NULLS LAST LIMIT 1"), {"w": ws, "t": team})).scalar_one()
            await update_issue(issue, UpdateIssueInput(statusId=done), ws, owner, db)
            assert (await service.screen(lead, screen_id))["html"] == "<h1>done</h1>"
            assert (await service.screen(lead, detail))["html"] == "<h1>moved</h1>"
            assert [p["key"] for p in await service.issue_proposals(lead, "UIM-1")] == ["/issues/[id]"]

            # The design kit starts empty at version 0; a write keeps the part it does not send,
            # a stale version conflicts, a viewer cannot write, and the canvas reports the version.
            # VI: Design kit bắt đầu rỗng ở version 0; lần ghi giữ phần không gửi, version cũ bị
            # VI: xung đột, viewer không ghi được, và canvas báo version của kit.
            assert (await service.kit(policy(viewer), repo))["version"] == 0
            await status(403, service.set_kit(policy(viewer), repo, KitInput(head="<style></style>", expectedVersion=0)))
            await service.set_kit(lead, repo, KitInput(head="<style>.btn{}</style>", components="<button class=btn>OK</button>", expectedVersion=0))
            assert (await status(409, service.set_kit(lead, repo, KitInput(head="x", expectedVersion=0)))).details["currentVersion"] == 1
            await service.set_kit(lead, repo, KitInput(head="<style>.btn{color:red}</style>", expectedVersion=1))
            kit = await service.kit(lead, repo)
            assert (kit["version"], kit["components"], kit["guidelines"]) == (2, "<button class=btn>OK</button>", "")
            await service.set_kit(lead, repo, KitInput(guidelines="## Messages\nShort and polite.", expectedVersion=2))
            kit = await service.kit(lead, repo)
            assert (kit["version"], kit["guidelines"], kit["head"]) == (3, "## Messages\nShort and polite.", "<style>.btn{color:red}</style>")
            assert await service.kit_head(db, repo) == "<style>.btn{color:red}</style>"
            assert (await service.canvas(lead, repo))["kitVersion"] == 3

            # The check finds a broken link, hand-written colours once a kit exists, a missing spec,
            # and an FDS acceptance criterion that no screen cites until a spec rule does.
            # VI: Kiểm tra phát hiện liên kết hỏng, màu viết tay khi đã có kit, thiếu spec, và tiêu
            # VI: chí chấp nhận trong FDS chưa màn hình nào nêu cho tới khi có quy tắc trích dẫn.
            fds = cuid()
            await db.execute(text("""INSERT INTO documents(id,workspace_id,team_id,title,content,doc_type,created_by,updated_by,created_at,updated_at)
                VALUES (:id,:w,:t,'FDS · Issues',:content,'FDS',:u,:u,:now,:now)"""),
                {"id": fds, "w": ws, "t": team, "u": owner["id"], "now": now,
                 "content": "## Tiêu chí chấp nhận\n- Archived issues are hidden.\n"})
            await db.execute(text("INSERT INTO document_links(id,document_id,workspace_id,issue_id) VALUES (:id,:d,:w,:i)"),
                             {"id": cuid(), "d": fds, "w": ws, "i": stray})
            await db.execute(text("UPDATE issues SET project_id=:p WHERE id=:i"), {"p": project, "i": stray})
            await service.upsert_screens(lead, UpsertScreensInput(repositoryId=repo, issueId="UIM-2", screens=[
                {"key": "/reports", "name": "Reports", "html": '<p style="color:#ff0000">x</p><a data-goto="/nowhere">go</a>'},
            ]))
            report = await check_screens(policy(viewer), repo, "UIM-2")
            codes = {(f["screen"], f["code"]) for f in report["findings"]}
            assert report["checked"] == ["/reports"]
            assert {("/reports", "broken_link"), ("/reports", "raw_color"), ("/reports", "spec_purpose"),
                    ("", "criterion_missing")} <= codes
            await service.upsert_screens(lead, UpsertScreensInput(repositoryId=repo, issueId="UIM-2", screens=[
                {"key": "/reports", "name": "Reports", "html": '<p class="muted">x</p><a data-goto="/issues">go</a>',
                 "spec": {"purpose": "Report", "rules": [{"rule": "Hide archived", "criterion": "archived issues are HIDDEN"}]}},
            ]))
            assert (await check_screens(lead, repo, "UIM-2"))["findings"] == []

            # A flow is written whole with a version; a step on a missing screen is a check error.
            # VI: Luồng được ghi nguyên luồng kèm version; bước trỏ tới màn hình không có là lỗi kiểm tra.
            flow = {"repositoryId": repo, "key": "triage", "name": "Triage", "fdsRef": "FDS · Issues > Rules",
                    "steps": [{"screen": "/issues", "action": "Open an issue", "role": "Member"},
                              {"screen": "/issues/[id]", "action": "Close it", "condition": "No open sub-issues", "outcome": "Done"}]}
            await status(403, service.upsert_flow(policy(viewer), FlowInput(**flow, expectedVersion=0)))
            assert (await service.upsert_flow(lead, FlowInput(**flow, expectedVersion=0)))["version"] == 1
            assert (await status(409, service.upsert_flow(lead, FlowInput(**flow, expectedVersion=0)))).details["currentVersion"] == 1
            flow["steps"].append({"screen": "/missing", "action": "Report"})
            assert (await service.upsert_flow(lead, FlowInput(**flow, issueId="UIM-1", expectedVersion=1)))["version"] == 2
            listed = (await service.flows(policy(viewer), repo))[0]
            assert (listed["version"], listed["issueIdentifier"], listed["steps"][1]["condition"]) == (2, "UIM-1", "No open sub-issues")
            assert ("", "flow_screen") in {(f["screen"], f["code"]) for f in (await check_screens(lead, repo))["findings"]}
            assert (await service.delete_flow(lead, repo, "triage"))["deleted"] is True
            await status(404, service.delete_flow(lead, repo, "triage"))

            # Readers comment; a reply joins its thread without a pin; the author or a writer resolves.
            # VI: Người đọc góp ý được; trả lời gắn vào thread và không có ghim; người viết hoặc người
            # VI: có quyền ghi đánh dấu đã xử lý.
            await status(404, service.add_comment(policy(outsider), screen_id, CommentInput(body="x")))
            first = await service.add_comment(policy(viewer), screen_id, CommentInput(body="Too dense", x=10, y=20))
            reply = await service.add_comment(lead, screen_id, CommentInput(body="Spaced out", parentId=first["id"], x=50, y=50))
            assert reply["parentId"] == first["id"]
            other = await service.add_comment(lead, screen_id, CommentInput(body="Rename the button"))
            listed = await service.comments(policy(viewer), screen_id)
            assert [(c["body"], c["x"], c["parentId"]) for c in listed] == [
                ("Too dense", 10, None), ("Spaced out", None, first["id"]), ("Rename the button", None, None)]
            assert next(s for s in (await service.canvas(lead, repo))["screens"] if s["id"] == screen_id)["openComments"] == 2
            await status(403, service.resolve_comment(policy(viewer), other["id"]))
            assert (await service.resolve_comment(policy(viewer), reply["id"]))["id"] == first["id"]
            assert [c["body"] for c in await service.comments(lead, screen_id)] == ["Rename the button"]
            assert len(await service.comments(lead, screen_id, include_resolved=True)) == 3

            # Rendering sends the screen with the storage shim and the kit's head after the doctype
            # to the ui-renderer service and returns its PNG; without the service it is a 503.
            # VI: Render gửi màn hình kèm shim storage và head của kit sau doctype tới service
            # VI: ui-renderer rồi trả ảnh PNG; không có service thì trả 503.
            sent = {}

            def renderer(request):
                sent.update(json.loads(request.content), auth=request.headers.get("authorization"))
                return httpx.Response(200, content=b"\x89PNG fake")

            real_client = httpx.AsyncClient
            service.httpx.AsyncClient = lambda **kw: real_client(transport=httpx.MockTransport(renderer), **kw)
            try:
                settings = SimpleNamespace(ui_renderer_url="http://renderer", ui_renderer_token="secret")
                shot = await service.render(policy(viewer), settings, screen_id, device="mobile")
            finally:
                service.httpx.AsyncClient = real_client
            assert base64.b64decode(shot["imageBase64"]) == b"\x89PNG fake" and shot["mimeType"] == "image/png"
            assert (sent["width"], sent["height"], sent["auth"]) == (390, 844, "Bearer secret")
            assert sent["html"].startswith("<script>(function(){") and sent["html"].endswith("<style>.btn{color:red}</style><h1>done</h1>")
            await status(503, service.render(lead, SimpleNamespace(ui_renderer_url="", ui_renderer_token=""), screen_id))

            # Moving many screens changes positions only; a screen of another canvas moves nothing.
            # VI: Dời nhiều màn hình chỉ đổi vị trí; màn hình của canvas khác làm cả lô không dời.
            from app.modules.ui_map.contracts import ScreenPosition
            before = (await service.screen(lead, screen_id))["version"]
            await status(403, service.move_many(policy(viewer), repo, [ScreenPosition(screenId=screen_id, x=1, y=2)]))
            await status(404, service.move_many(lead, repo, [ScreenPosition(screenId=screen_id, x=1, y=2),
                                                              ScreenPosition(screenId=cuid(), x=3, y=4)]))
            assert (await service.screen(lead, screen_id))["x"] != 1
            assert (await service.move_many(lead, repo, [ScreenPosition(screenId=screen_id, x=1, y=2)]))["moved"] == 1
            moved = await service.screen(lead, screen_id)
            assert (moved["x"], moved["y"], moved["version"]) == (1, 2, before)

            await service.move(lead, screen_id, 10, 20)
            await status(403, service.delete(policy(viewer), screen_id))
            await service.delete(lead, screen_id)
            await status(404, service.screen(lead, screen_id))
            await db.rollback()
