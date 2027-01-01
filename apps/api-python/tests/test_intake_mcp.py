"""Portal requests through MCP (DTD-1880): what an agent reads, what it may decide, and what it must
leave to a person.

VI: Yêu cầu của cổng qua MCP (DTD-1880): agent đọc được gì, được quyết định gì, và phải để gì cho người.
"""

import base64
from dataclasses import replace

import pytest

from app.core.errors import ApiError
from app.modules.intake.mcp_tools import _phrases, _words
from app.modules.mcp.application import ToolApplication
from app.modules.mcp.compact import split_images
from app.modules.mcp.connections import authenticate, create
from app.modules.mcp.contracts import ConnectionInput
from app.modules.mcp.domain import ALL_SCOPES, READ_SCOPES
from app.modules.mcp.registry import visible_tools
from app.modules.work_items.bug_template import BUG_TEMPLATE
from tests.test_intake_portal import PNG, Storage, needs_database, run
from tests.test_intake_triage import decide, new, requests
from tests.test_service_desk_asks import add_project

KEY = "intake-key-{}"


def test_words_ignore_accents_and_pictures():
    assert _words("Xuất EXCEL bị lỗi, Đơn đơn số 5") == ["xuat", "excel", "bi", "loi", "don", "so"]
    assert _phrases("![xuat excel loi font](/x)\nXuất Excel bị lỗi font. Ngắn quá") == ["Xuất Excel bị lỗi font"]


def test_pictures_leave_the_json():
    one = {"mimeType": "image/png", "imageBase64": "AA"}
    assert split_images({"id": 1, **one}) == ({"id": 1, "mimeType": "image/png"}, [("AA", "image/png")])
    assert split_images({"id": 1, "images": [{"a": 1, **one}, {"a": 2, **one}]}) == (
        {"id": 1, "images": [{"a": 1, "mimeType": "image/png"}, {"a": 2, "mimeType": "image/png"}]}, [("AA", "image/png")] * 2)
    assert split_images({"id": 1, "images": []}) == ({"id": 1, "images": []}, [])


class Agent:
    """An MCP connection of one person. VI: Một kết nối MCP của một người."""

    def __init__(self, world, principal):
        self.app, self.principal, self.used = ToolApplication(world.factory, replace(world.plain, mcp_enabled=True, mcp_writes_enabled=True)), principal, 0

    async def __call__(self, name, **arguments):
        return await self.app.call(self.principal, name, arguments)

    async def write(self, name, **arguments):
        self.used += 1
        return (await self(name, idempotencyKey=KEY.format(self.used), **arguments))["data"]

    async def refused(self, name, status, write=False, **arguments):
        with pytest.raises(ApiError) as error:
            await (self.write if write else self)(name, **arguments)
        assert error.value.status_code == status, error.value.message
        return error.value


async def agent(world, person="member", scopes=ALL_SCOPES, **grant):
    async with world.factory() as db:
        made = await create(db, world.workspace, world.people[person], ConnectionInput(name="Agent", scopes=sorted(scopes), **grant))
        await db.commit()
        return Agent(world, await authenticate(db, made["token"]))


def close(part="Nút Duyệt", **values):
    return {"part": part, "action": "propose_close", "outcome": "invalid", "explanation": "Nút chỉ hiện với người duyệt.", **values}


@needs_database
def test_an_agent_reads_decides_and_leaves_the_closing_to_a_person(monkeypatch):
    async def scenario(world):
        portal, (first, second) = await requests(
            world, {"content": "Xuất Excel bị lỗi font chữ"},
            {"content": "Trang báo cáo xuất Excel lỗi font\n![a](upload:p)\nNút Duyệt không thấy", "files": [("p", "shot.png", PNG), ("t", "log.txt", b"loi")]})
        ai = await agent(world)
        waiting = await ai("list_intake_submissions")
        assert [item["code"] for item in waiting["items"]] == ["YC-1", "YC-2"] and waiting["guide"] and waiting["items"][1]["images"] == 1
        made = await ai.write("triage_intake_submission", submissionId=first, expectedVersion=1, results=[new(world, "Lỗi font khi xuất Excel")])
        assert (made["code"], made["parts"][0]["item"], made["parts"][0]["visibility"], made["parts"][0]["needsApproval"]) == ("YC-1", "CV-1", "draft", False)

        # One read brings the picture, the projects and the likely repeat.
        # VI: Một lần đọc có đủ ảnh, dự án và việc có khả năng trùng.
        read = await ai("get_intake_submission", submissionId="yc-2")
        assert [base64.b64decode(item["imageBase64"]) for item in read["images"]] == [PNG] and read["imagesNotShown"] == []
        assert ([item["id"] for item in read["projects"]], read["related"][0]["identifier"], read["related"][0]["item"]["code"]) == ([world.project], made["parts"][0]["issue"], "CV-1")
        assert read["bugTemplate"] == BUG_TEMPLATE and "bugTemplate" in " ".join(waiting["guide"])
        assert "images" not in await ai("get_intake_submission", submissionId=second, includeImages=False)
        assert (await ai("read_attachment_text", attachmentId=read["files"][1]["id"]))["text"] == "loi"
        found = await ai("search_intake_related", portalId=portal["id"], phrases=["loi FONT excel", "không liên quan gì"])
        assert found["items"][0]["issueId"] == read["related"][0]["issueId"]
        assert (await ai("search_intake_related", portalId=portal["id"], phrases=["máy in hỏng"]))["items"] == []

        known = read["related"][0]["issueId"]
        parts = [{"part": "Lỗi font", "action": "duplicate", "issueId": known, "note": "Thêm ảnh"}, close()]
        done = await ai.write("triage_intake_submission", submissionId=second, expectedVersion=read["version"], results=parts)
        assert [(item["status"], item["needsApproval"]) for item in done["parts"]] == [("accepted", False), ("reviewing", True)]
        # Every part has its result, so the bug template is left out. VI: Mọi việc đã có kết quả nên không kèm mẫu báo lỗi nữa.
        assert "bugTemplate" not in await ai("get_intake_submission", submissionId=second)
        # The same key gives the same answer and no second comment. VI: Cùng khoá thì cùng kết quả, không có bình luận thứ hai.
        again = await ai("triage_intake_submission", idempotencyKey=KEY.format(ai.used), submissionId=second, expectedVersion=read["version"], results=parts)
        assert again["data"] == done
        assert (await world.sql("SELECT count(*) FROM comments WHERE issue_id=:id", id=known))[0][0] == 1

        # The sender sees "under review", not the draft reason. VI: Người gửi thấy "đang xem xét", không thấy lý do nháp.
        mine = f"/api/v1/intake/portals/{portal['id']}/mine/2"
        seen = (await world.ann.get(mine)).json()["data"]
        assert (seen["status"], [part["status"] for part in seen["parts"]], seen["parts"][1]["explanation"]) == ("reviewing", ["accepted", "reviewing"], None)
        assert "Nút chỉ hiện" not in (await world.ann.get(mine)).text and "viaMcp\":true" not in (await world.ann.get(mine)).text.replace(" ", "")
        team = (await world.member.get(world.manage(f"/submissions/{second}"))).json()["data"]
        assert (team["state"], team["parts"][1]["proposed"], team["parts"][1]["explanation"]) == ("reviewing", True, "Nút chỉ hiện với người duyệt.")
        assert [message["viaMcp"] for message in team["messages"]] == [True, True]

        # A person approves it, in their own words. VI: Người thật duyệt, bằng lời của mình.
        approved = await decide(world, second, {"position": 2, "part": "Nút Duyệt", "action": "close", "outcome": "invalid", "explanation": "Anh xin quyền qua trưởng phòng."})
        assert (approved.json()["data"]["state"], approved.json()["data"]["parts"][1]["proposed"]) == ("resolved", False)
        seen = (await world.ann.get(mine)).json()["data"]
        assert (seen["status"], seen["parts"][1]["explanation"]) == ("accepted", "Anh xin quyền qua trưởng phòng.")
        version = approved.json()["data"]["version"]
        assert "reopen" in (await ai.refused("triage_intake_submission", 409, True, submissionId=second, expectedVersion=version, results=[close(position=2)])).message
        context = await ai("get_issue_context", issueId=known)
        assert (context["intake"]["code"], [item["code"] for item in context["intake"]["requests"]]) == ("CV-1", ["YC-1", "YC-2"])

    run(monkeypatch, scenario)


@needs_database
def test_a_proposal_alone_a_question_and_a_changed_public_text(monkeypatch):
    async def scenario(world):
        portal, (first, second) = await requests(world, {"content": "Một"}, {"content": "Hai"})
        ai = await agent(world)
        asked = await ai.write("ask_intake_submitter", submissionId=first, expectedVersion=1, question="Anh dùng trình duyệt nào?")
        assert asked["state"] == "waiting"
        assert "currentVersion is 2" in (await ai.refused("ask_intake_submitter", 409, True, submissionId=first, expectedVersion=1, question="Lại hỏi")).message
        await ai.refused("ask_intake_submitter", 400, True, submissionId=first, expectedVersion=2, question="![a](https://elsewhere.test/a.png)")
        mine = f"/api/v1/intake/portals/{portal['id']}/mine"
        assert (await world.ann.get(f"{mine}/1")).json()["data"]["messages"][0]["content"] == "Anh dùng trình duyệt nào?"
        assert (await ai("list_intake_submissions", needs="overdue_reply"))["total"] == 0
        await world.sql("UPDATE intake_submissions SET waiting_since = waiting_since - interval '8 days' WHERE id=:id", id=first)
        assert [item["code"] for item in (await ai("list_intake_submissions", needs="overdue_reply"))["items"]] == ["YC-1"]

        await ai.write("triage_intake_submission", submissionId=second, expectedVersion=1, results=[close("Hai")])
        seen = (await world.ann.get(f"{mine}/2")).json()["data"]
        assert (seen["status"], seen["messages"]) == ("reviewing", [])
        # Nobody can close it around the proposal. VI: Không ai đóng được yêu cầu mà bỏ qua đề xuất.
        listed = (await world.member.get(world.manage("/submissions") + "&state=reviewing")).json()["data"]
        assert [item["id"] for item in listed] == [second]
        version = (await ai("get_intake_submission", submissionId=second))["version"]
        await ai.write("triage_intake_submission", submissionId=second, expectedVersion=version, results=[new(world, "Hai", position=1)])

        (item, number), = await world.sql("SELECT id, version FROM intake_items WHERE portal_id=:id", id=portal["id"])
        await world.member.post(world.manage("/items/visibility"), json={"itemIds": [item], "visibility": "published"})
        changed = await ai.write("update_intake_item", itemId=item, expectedVersion=number + 1, body="Mới ![a](https://elsewhere.test/a.png)")
        assert (changed["visibility"], changed["needsPublishing"], changed["code"]) == ("draft", True, "CV-1")
        assert await world.sql("SELECT title, body, visibility, version FROM intake_items WHERE id=:id", id=item) == [("Hai", "Mới", "draft", changed["version"])]
        await ai.refused("update_intake_item", 409, True, itemId=item, expectedVersion=1, title="Khác")
        await ai.refused("update_intake_item", 400, True, itemId=item, expectedVersion=changed["version"])

    run(monkeypatch, scenario)


@needs_database
def test_only_the_receiving_team_reaches_requests_and_only_with_the_scopes(monkeypatch):
    async def scenario(world):
        portal, (first,) = await requests(world, {"content": "Riêng", "files": [("p", "a.png", PNG)]})
        assert not {tool.name for tool in visible_tools((await agent(world, scopes=READ_SCOPES)).principal, True)} & {"list_intake_submissions", "get_intake_submission"}
        ((picture,),) = await world.sql("SELECT id FROM attachments WHERE entity_type='intake-submission' AND entity_id=:id", id=first)
        await (await agent(world, scopes=READ_SCOPES)).refused("read_attachment_image", 403, attachmentId=picture)

        # The workspace owner leads the team here; a colleague is only in the workspace.
        # VI: Chủ workspace ở đây thuộc team; đồng nghiệp chỉ thuộc workspace.
        outside = await agent(world, "colleague")
        assert (await outside("list_intake_submissions"))["items"] == []
        await outside.refused("get_intake_submission", 404, submissionId=first)
        await outside.refused("read_attachment_image", 404, attachmentId=picture)
        await outside.refused("search_intake_related", 404, portalId=portal["id"], phrases=["riêng"])
        await outside.refused("ask_intake_submitter", 404, True, submissionId=first, expectedVersion=1, question="Ai đó?")
        guest = await agent(world, "guest")
        assert (await guest("get_intake_submission", submissionId="YC-1"))["code"] == "YC-1"
        await guest.refused("ask_intake_submitter", 403, True, submissionId=first, expectedVersion=1, question="Ai đó?")
        await guest.refused("triage_intake_submission", 403, True, submissionId=first, expectedVersion=1, results=[close()])

        # A grant must hold every project of the portal. VI: Phạm vi phải có đủ mọi dự án của cổng.
        async with world.factory() as db:
            other = await add_project(db, world.workspace, world.team, enabled=False)
            await db.commit()
        async def listed(**grant):
            found = await (await agent(world, **grant))("list_intake_submissions")
            return found["total"], "1 portal(s)" in found.get("notice", "")

        assert (await listed(projectIds=[world.project]), await listed(projectIds=[other]), await listed()) == ((1, False), (0, True), (1, False))
        await world.sql("INSERT INTO intake_portal_projects(portal_id, project_id) VALUES (:portal, :project)", portal=portal["id"], project=other)
        assert (await listed(projectIds=[world.project]), await listed(projectIds=[world.project, other])) == ((0, True), (1, False))

        resources = [(await client.get(f"/api/v1/mcp/resources?workspaceId={world.workspace}")).json()["data"]["intake"] for client in (world.member, world.colleague)]
        assert resources == [True, False]

    run(monkeypatch, scenario)


@needs_database
def test_an_agent_cannot_close_and_a_failed_decision_leaves_no_file(monkeypatch):
    async def scenario(world):
        _, (first,) = await requests(world, {"content": "Riêng", "files": [("p", "a.png", PNG)]})
        ai = await agent(world)
        before = dict(Storage.objects)
        for bad in ({"part": "x", "action": "close", "outcome": "invalid", "explanation": "x"}, close(explanation=" "), close(outcome=None), new(world, explanation="Gửi thẳng"), new(world, typo=1), new(world, projectId="nope")):
            await ai.refused("triage_intake_submission", 400, True, submissionId=first, expectedVersion=1, results=[bad])
        await ai.refused("triage_intake_submission", 404, True, submissionId="gone", expectedVersion=1, results=[close()])
        real = ToolApplication.audit

        async def broken(self, db, principal, name, correlation, outcome, *rest, **more):
            if outcome == "succeeded":
                raise RuntimeError("audit is down")
            return await real(self, db, principal, name, correlation, outcome, *rest, **more)

        monkeypatch.setattr(ToolApplication, "audit", broken)
        with pytest.raises(RuntimeError):
            await ai.write("triage_intake_submission", submissionId=first, expectedVersion=1, results=[new(world)])
        assert Storage.objects == before
        assert await world.sql("SELECT state, version FROM intake_submissions WHERE id=:id", id=first) == [("new", 1)]

    run(monkeypatch, scenario)
