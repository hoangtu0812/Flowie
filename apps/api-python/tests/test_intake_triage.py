"""Triage of portal requests (DTD-1880): what each part becomes, what the sender then sees, and what
other departments read.

VI: Phân loại yêu cầu của cổng (DTD-1880): từng phần trở thành gì, người gửi thấy gì sau đó, và phòng
VI: ban khác đọc được gì.
"""

import asyncio

import pytest

from app.modules.intake import triage as triage_service
from app.modules.intake.status import part_status, progress, request_status
from app.modules.intake.triage import PublicText
from tests.test_intake_portal import (
    PNG,
    Storage,
    join,
    needs_database,
    post,
    run,
    send,
)


def result(outcome, category=None, note=None, proposed=False):
    return {"outcome": outcome, "category": category, "close_note": note, "proposed": proposed}


def test_progress_follows_the_issue_and_a_canceled_one_needs_a_reason():
    assert [progress(item, None) for item in ("TRIAGE", "BACKLOG", "UNSTARTED", "STARTED", "COMPLETED")] == ["accepted"] * 3 + ["in_progress", "done"]
    assert (progress("CANCELED", None), progress("CANCELED", " "), progress("CANCELED", "Hết ngân sách")) == ("reviewing", "reviewing", "declined")
    assert part_status(result("invalid", proposed=True)) == "reviewing"


@pytest.mark.parametrize(
    "state,results,expected",
    [
        ("new", [result("created", "STARTED")], "pending"),
        ("reviewing", [], "reviewing"),
        ("waiting", [result("invalid")], "needs_info"),
        ("withdrawn", [], "withdrawn"),
        ("resolved", [], "pending"),
        ("resolved", [result("created", "UNSTARTED")], "accepted"),
        ("resolved", [result("created", "UNSTARTED"), result("invalid")], "accepted"),
        ("resolved", [result("created", "STARTED"), result("created", "UNSTARTED")], "in_progress"),
        ("resolved", [result("created", "COMPLETED"), result("created", "UNSTARTED")], "in_progress"),
        ("resolved", [result("created", "COMPLETED"), result("duplicate", "STARTED")], "in_progress"),
        ("resolved", [result("created", "COMPLETED"), result("created", "CANCELED", "Không làm")], "done"),
        ("resolved", [result("created", "COMPLETED"), result("created", "CANCELED")], "reviewing"),
        ("resolved", [result("created", "COMPLETED"), result("declined")], "done"),
        ("resolved", [result("created", "CANCELED")], "reviewing"),
        ("resolved", [result("created", "CANCELED", "Không làm")], "declined"),
        ("resolved", [result("duplicate", "STARTED"), result("duplicate", "COMPLETED")], "duplicate"),
        ("resolved", [result("duplicate", "UNSTARTED"), result("invalid")], "accepted"),
        ("resolved", [result("created", "STARTED"), result("invalid", proposed=True)], "reviewing"),
        *[("resolved", [result(item), result(item)], item) for item in ("invalid", "already_done", "out_of_scope", "declined", "no_response")],
        ("resolved", [result("invalid"), result("out_of_scope")], "closed"),
    ],
)
def test_one_status_from_state_results_and_issues(state, results, expected):
    assert request_status(state, results) == expected


def test_an_issue_names_a_request_without_a_department():
    assert triage_service._origin({"number": 3, "submitter_name": "Ann", "on_behalf_name": None, "department": None}) == "YC-3 · Ann"
    assert triage_service._origin({"number": 3, "submitter_name": "Ann", "on_behalf_name": "B*n", "department": "KT"}) == "YC-3 · Ann gửi hộ B\\*n · KT"


def test_public_text_carries_no_pictures():
    assert PublicText(title="Xuất Excel", body="Trước\n\n![a](/api/v1/attachments/x/preview)\n\nsau ![b](https://elsewhere.test/x.png)").body == "Trước\n\nsau"


async def requests(world, *posts):
    """A portal with requests of Ann, and their ids. VI: Một cổng có các yêu cầu của Ann, kèm id."""
    portal = await world.portal()
    await join(world.ann, portal)
    await join(world.ben, portal)
    for values in posts or ({},):
        assert (await send(world.ann, portal, **values)).status_code == 201
    rows = await world.sql("SELECT id FROM intake_submissions WHERE portal_id=:id ORDER BY number", id=portal["id"])
    return portal, [row[0] for row in rows]


def new(world, part="Xuất Excel", **values):
    return {"part": part, "action": "create", "projectId": world.project, "issue": {"title": part, "description": "Cần làm"}, "public": {"title": part, "body": "Nội dung chung"}, **values}


async def decide(world, submission, *parts, client=None, version=None):
    client = client or world.member
    if version is None:
        version = (await world.lead.get(world.manage(f"/submissions/{submission}"))).json()["data"]["version"]
    return await client.post(world.manage(f"/submissions/{submission}/triage"), json={"expectedVersion": version, "results": list(parts)})


async def move(world, issue, category, note=None):
    await world.sql("UPDATE issues SET status_id=(SELECT id FROM issue_statuses WHERE workspace_id=:workspace AND category=CAST(:category AS \"IssueStatusCategory\") LIMIT 1) WHERE id=:id",
                    workspace=world.workspace, category=category, id=issue)


@needs_database
def test_a_request_becomes_an_issue_a_repeat_and_a_closed_part(monkeypatch):
    async def scenario(world):
        portal, (first, second) = await requests(
            world, {"content": "Cũ"}, {"content": "Lỗi ![a](upload:p)\nvà nút bị ẩn", "files": [("p", "shot.png", PNG), ("t", "log.txt", b"loi")], "department": "Kế *toán* ![x](http://e.test)"})
        base = f"/api/v1/intake/portals/{portal['id']}"
        assert (await decide(world, first, new(world, "Lọc theo ngày"))).status_code == 200
        known = (await world.member.get(world.manage(f"/submissions/{first}"))).json()["data"]["parts"][0]

        detail = (await world.member.get(world.manage(f"/submissions/{second}"))).json()["data"]
        assert (detail["canTriage"], detail["canPublish"], [item["id"] for item in detail["projects"]]) == (True, True, [world.project])
        picture, log = detail["content"].split("/attachments/")[1].split("/")[0], detail["files"][1]["id"]
        done = await decide(
            world, second,
            new(world, "Lỗi font", issue={"title": "Lỗi font khi xuất", "description": f"Ảnh ![a](/api/v1/attachments/{picture}/preview)", "issueType": "BUG", "severity": "HIGH", "attachmentIds": []},
                public={"title": "Lỗi font", "body": "Chữ bị vỡ", "attachmentIds": [picture]}),
            {"part": "Lọc", "action": "duplicate", "issueId": known["issue"]["id"], "note": "Thêm ảnh trên Edge", "explanation": "Đang làm rồi"},
            {"part": "Nút Duyệt", "action": "close", "outcome": "invalid", "explanation": "Nút chỉ hiện với người có quyền."},
        )
        assert done.status_code == 200, done.text
        team = done.json()["data"]
        assert [(item["outcome"], item["item"] and item["item"]["number"], item["status"]) for item in team["parts"]] == [("created", 2, "accepted"), ("duplicate", 1, "accepted"), ("invalid", None, "invalid")]
        assert (team["status"], team["parts"][1]["issue"]["id"]) == ("accepted", known["issue"]["id"])

        # The new issue: in triage, with only the picture its text uses, and the request named as plain text.
        # VI: Issue mới: ở nhóm Triage, chỉ có ảnh mà mô tả dùng, và tên yêu cầu chỉ là chữ thường.
        issue = team["parts"][0]["issue"]["id"]
        ((body, reporter, creator, category),) = await world.sql("SELECT i.description, i.reporter_id, i.creator_id, s.category FROM issues i JOIN issue_statuses s ON s.id=i.status_id WHERE i.id=:id", id=issue)
        copied = await world.sql("SELECT id, uploaded_by, object_key FROM attachments WHERE entity_type='issue' AND entity_id=:id", id=issue)
        assert len(copied) == 1 and copied[0][0] != picture and f"/attachments/{copied[0][0]}/preview" in body and picture not in body
        assert Storage.objects[copied[0][2]] == PNG
        assert "YC-2 · Ann · Kế \\*toán\\* \\!\\[x\\](http://e.test)" in body
        assert (reporter, creator, category in ("TRIAGE", "UNSTARTED")) == (world.people["member"]["id"],) * 2 + (True,)

        # The repeated issue keeps the new evidence inside the team. VI: Issue bị trùng giữ bằng chứng mới trong nội bộ team.
        ((comment,),) = await world.sql("SELECT content FROM comments WHERE issue_id=:id", id=known["issue"]["id"])
        assert "Thêm ảnh trên Edge" in comment and "nút bị ẩn" in comment and picture not in comment
        assert len(await world.sql("SELECT 1 FROM attachments WHERE entity_type='issue' AND entity_id=:id", id=known["issue"]["id"])) == 2

        response = await world.ann.get(f"{base}/mine/2")
        mine = response.json()["data"]
        assert mine["parts"] == [
            {"part": "Lỗi font", "status": "accepted", "duplicate": False, "explanation": None, "item": {"number": 2, "title": None, "published": False}},
            {"part": "Lọc", "status": "accepted", "duplicate": True, "explanation": "Đang làm rồi", "item": {"number": 1, "title": None, "published": False}},
            {"part": "Nút Duyệt", "status": "invalid", "duplicate": False, "explanation": "Nút chỉ hiện với người có quyền.", "item": None},
        ]
        assert [(item["kind"], item["event"], item["outcome"]) for item in mine["messages"]] == [("explanation", None, "duplicate"), ("explanation", None, "invalid"), ("event", "triaged", None)]
        assert (mine["canWithdraw"], mine["messages"][0]["item"], mine["messages"][0]["author"]) == (False, 1, None)
        for secret in (issue, known["issue"]["id"], known["issue"]["identifier"], world.people["member"]["id"], "Edge", world.project, "Lỗi font khi xuất"):
            assert secret not in response.text
        assert (await world.ben.get(f"{base}/mine/2")).status_code == 404
        assert log

    run(monkeypatch, scenario)


@needs_database
def test_nothing_is_written_when_a_part_is_wrong_or_a_file_fails(monkeypatch):
    async def scenario(world):
        portal, (submission,) = await requests(world, {"files": [("p", "shot.png", PNG)], "content": "![a](upload:p)"})
        counts = "SELECT (SELECT count(*) FROM issues WHERE workspace_id=:w), (SELECT count(*) FROM intake_items WHERE portal_id=:p), (SELECT count(*) FROM intake_results WHERE submission_id=:s), (SELECT count(*) FROM attachments WHERE workspace_id=:w)"
        outside = (await world.owner.post("/api/v1/issues", json={"workspaceId": world.workspace, "title": "Ngoài team"})).json()["data"]["id"]
        before = await world.sql(counts, w=world.workspace, p=portal["id"], s=submission)
        wrong = await decide(world, submission, new(world), new(world, projectId="other"), {"part": "A", "action": "close", "outcome": "invalid", "explanation": "  "},
                             {"part": "B", "action": "duplicate", "issueId": "missing"}, {"part": "C", "action": "duplicate", "issueId": outside}, {"part": "D", "action": "close", "position": 4, "outcome": "invalid", "explanation": "x"},
                             new(world, public={"title": "Ảnh lạ", "attachmentIds": ["stranger"]}))
        assert wrong.status_code == 400
        assert wrong.json()["message"] == ("Part 2: choose a project of this portal; Part 3: write an explanation for the sender; Part 4: this issue was not found; "
                                           "Part 5: the issue must belong to the receiving team; Part 6: this part does not exist; Part 7: public pictures must be pictures of this request.")
        assert (await decide(world, submission, *[new(world, f"P{n}") for n in range(11)])).status_code == 400
        assert (await decide(world, submission, new(world), version=9)).status_code == 409
        # A failure after the first part leaves neither its issue nor the copied file.
        # VI: Lỗi sau phần đầu không để lại issue của phần đó lẫn tệp đã chép.
        stored = set(Storage.objects)
        real = triage_service.create_issue
        calls = []

        async def second_fails(payload, user, db):
            calls.append(payload.title)
            if len(calls) == 2:
                raise RuntimeError("database went away")
            return await real(payload, user, db)

        monkeypatch.setattr(triage_service, "create_issue", second_fails)
        failed = await decide(world, submission, new(world, "Một"), new(world, "Hai"))
        assert (failed.status_code, calls) == (500, ["Một", "Hai"])
        monkeypatch.setattr(triage_service, "create_issue", real)
        assert set(Storage.objects) == stored
        assert await world.sql(counts, w=world.workspace, p=portal["id"], s=submission) == before
        # Two people at once: one decision stands. VI: Hai người cùng lúc: chỉ một quyết định được ghi.
        answers = await asyncio.gather(decide(world, submission, new(world), client=world.member, version=1), decide(world, submission, new(world), client=world.lead, version=1))
        assert sorted(item.status_code for item in answers) == [200, 409]
        assert (await world.sql(counts, w=world.workspace, p=portal["id"], s=submission))[0][0] == before[0][0] + 1

    run(monkeypatch, scenario)


@needs_database
def test_a_question_an_answer_a_reopening_and_a_second_closing(monkeypatch):
    async def scenario(world):
        portal, (submission,) = await requests(world)
        at = f"/submissions/{submission}"
        base = f"/api/v1/intake/portals/{portal['id']}/mine/1"

        async def tell(kind, content="Lời nhắn", client=None):
            return await (client or world.member).post(world.manage(f"{at}/messages"), **post(content, kind=kind))

        async def seen():
            return (await world.ann.get(base)).json()["data"]["status"]

        assert (await world.member.post(world.manage(f"{at}/take"))).json()["data"]["status"] == "reviewing"
        assert (await world.member.post(world.manage(f"{at}/take"))).status_code == 409
        asked = await tell("question", "Anh dùng trình duyệt nào?")
        assert (asked.status_code, asked.json()["data"]["status"], asked.json()["data"]["waitingSince"] is not None) == (201, "needs_info", True)
        assert await seen() == "needs_info"
        # A reply while waiting keeps the clock. VI: Lời nhắn khi đang chờ không đặt lại mốc chờ.
        assert (await tell("reply")).json()["data"]["waitingSince"] == asked.json()["data"]["waitingSince"]
        assert (await tell("explanation")).status_code == 409
        assert (await tell("nonsense")).status_code == 400
        await world.ann.post(f"{base}/messages", **post("Edge"))
        assert await seen() == "pending"

        closing = {"part": "Cả bài", "action": "close", "outcome": "declined", "explanation": "Không nằm trong kế hoạch"}
        assert (await decide(world, submission, closing)).json()["data"]["status"] == "declined"
        assert (await tell("question")).status_code == 409
        # The sender disagrees; the team explains more and closes it with the same result.
        # VI: Người gửi không đồng ý; team giải thích thêm và đóng lại với kết quả cũ.
        again = (await world.ann.post(f"{base}/messages", **post("Vẫn cần"))).json()["data"]
        assert (again["status"], again["messages"][-1]["event"], again["parts"][0]["status"]) == ("pending", "reopened", "declined")
        assert (await tell("explanation", "Sẽ xét lại quý sau")).json()["data"]["status"] == "declined"
        # Or the team reopens it and turns the part into work. VI: Hoặc team mở lại và biến phần đó thành việc.
        assert (await world.member.post(world.manage(f"{at}/reopen"))).json()["data"]["status"] == "pending"
        assert (await world.member.post(world.manage(f"{at}/reopen"))).status_code == 409
        changed = (await decide(world, submission, {**new(world), "position": 1})).json()["data"]
        assert [(item["position"], item["outcome"]) for item in changed["parts"]] == [(1, "created")] and changed["status"] == "accepted"
        # Writing while the work goes on does not reopen it; after it is done, it does.
        # VI: Viết khi việc đang làm thì không mở lại; khi việc đã xong thì có.
        assert (await world.ann.post(f"{base}/messages", **post("Thêm ý"))).json()["data"]["status"] == "accepted"
        await move(world, changed["parts"][0]["issue"]["id"], "COMPLETED")
        assert await seen() == "done"
        assert (await world.ann.post(f"{base}/messages", **post("Chưa đúng"))).json()["data"]["status"] == "pending"
        added = (await decide(world, submission, {**closing, "part": "Ý thêm"})).json()["data"]
        assert [item["position"] for item in added["parts"]] == [1, 2]
        assert len(await world.sql("SELECT 1 FROM intake_items WHERE portal_id=:id", id=portal["id"])) == 1

    run(monkeypatch, scenario)


@needs_database
def test_only_people_of_the_team_publish_and_others_read_only_what_was_chosen(monkeypatch):
    async def scenario(world):
        portal, (submission,) = await requests(world, {"content": "Riêng ![a](upload:p) ![b](upload:q)", "files": [("p", "a.png", PNG), ("q", "b.png", PNG + b"2")]})
        base = f"/api/v1/intake/portals/{portal['id']}"
        files = {item["filename"]: item["id"] for item in (await world.member.get(world.manage(f"/submissions/{submission}"))).json()["data"]["files"]}
        chosen, private = files["a.png"], files["b.png"]
        made = (await decide(world, submission, new(world, public={"title": "Xuất Excel", "body": "Chung", "attachmentIds": [chosen]}))).json()["data"]
        item, issue = made["parts"][0]["item"]["id"], made["parts"][0]["issue"]
        page, picture = f"{base}/items/1", f"{base}/items/1/files/{chosen}"

        # A draft exists only for the team. VI: Bản nháp chỉ team biết.
        assert (await world.ben.get(f"{base}/items")).json()["data"] == {"items": [], "pending": [], "before": None}
        assert ((await world.ben.get(page)).status_code, (await world.ben.get(picture)).status_code) == (404, 404)

        async def publish(client, visibility="published", ids=(item,)):
            return (await client.post(world.manage("/items/visibility"), json={"itemIds": list(ids), "visibility": visibility})).status_code

        for client in (world.guest, world.viewer, world.colleague, world.ann):
            assert await publish(client) in (403, 404)
            assert (await client.post(world.manage(f"/submissions/{submission}/take"))).status_code in (403, 404)
            assert (await decide(world, submission, new(world), client=client)).status_code in (403, 404)
        await world.sql("UPDATE team_members SET role='BOT' WHERE user_id=:id", id=world.people["member"]["id"])
        assert await publish(world.member) == 403
        assert await publish(world.lead, ids=(item, "missing")) == 404
        assert await publish(world.lead) == 200

        ((listed,),) = [(await world.ben.get(f"{base}/items")).json()["data"]["items"]]
        assert {key: listed[key] for key in ("number", "title", "excerpt", "kind", "status", "requests", "mine")} == {"number": 1, "title": "Xuất Excel", "excerpt": "Chung", "kind": "request", "status": "accepted", "requests": 1, "mine": False}
        shown = await world.ben.get(page)
        assert set(shown.json()["data"]) == {"number", "title", "kind", "status", "requests", "duplicateOf", "updatedAt", "body", "closeNote", "files", "mine"}
        assert (shown.json()["data"]["mine"], [file["id"] for file in shown.json()["data"]["files"]]) == ([], [chosen])
        for secret in (issue["id"], issue["identifier"], item, world.project, "Ann", "Riêng", private):
            assert secret not in shown.text
        assert (await world.ann.get(page)).json()["data"]["mine"] == [1]
        got = await world.ben.get(picture)
        assert (got.content, got.headers["content-type"], got.headers["x-content-type-options"]) == (PNG, "image/png", "nosniff")
        assert (await world.ben.get(f"{base}/items/1/files/{private}")).status_code == 404
        assert (await world.ben.get(f"/api/v1/attachments/{chosen}/preview")).status_code == 404
        assert (await world.ann.get(f"{base}/mine/1")).json()["data"]["parts"][0]["item"] == {"number": 1, "title": "Xuất Excel", "published": True}

        # A bot account may not change what is public; a person may, once per version.
        # VI: Tài khoản bot không sửa được phần đã công khai; người thì được, mỗi version một lần.
        change = {"expectedVersion": 2, "title": "Xuất Excel theo tháng", "body": "Mới", "attachmentIds": [], "closeNote": None}
        assert (await world.member.patch(world.manage(f"/items/{item}"), json=change)).status_code == 403
        saved = await world.lead.patch(world.manage(f"/items/{item}"), json=change)
        assert (saved.json()["data"]["title"], saved.json()["data"]["files"], len(saved.json()["data"]["pictures"])) == ("Xuất Excel theo tháng", [], 2)
        assert (await world.lead.patch(world.manage(f"/items/{item}"), json=change)).status_code == 409
        assert (await world.lead.patch(world.manage(f"/items/{item}"), json={**change, "expectedVersion": 3, "attachmentIds": ["stranger"]})).status_code == 400
        assert (await world.ben.get(picture)).status_code == 404

        # Canceled work waits for a reason, then shows it. VI: Việc bị huỷ chờ lý do, có rồi thì hiện.
        await move(world, issue["id"], "CANCELED")
        assert ((await world.ben.get(page)).json()["data"]["status"], (await world.lead.get(world.manage("/items"))).json()["data"][0]["needsNote"]) == ("reviewing", True)
        await world.lead.patch(world.manage(f"/items/{item}"), json={**change, "expectedVersion": 3, "closeNote": "Đã có báo cáo khác"})
        assert [(await world.ben.get(page)).json()["data"][key] for key in ("status", "closeNote")] == ["declined", "Đã có báo cáo khác"]
        assert (await world.ann.get(f"{base}/mine/1")).json()["data"]["parts"][0]["explanation"] == "Đã có báo cáo khác"

        # An archived issue takes its item off the list; hiding does too.
        # VI: Issue bị lưu trữ thì việc rời danh sách; ẩn cũng vậy.
        await world.sql("UPDATE issues SET archived_at=now() WHERE id=:id", id=issue["id"])
        assert (await world.ben.get(page)).status_code == 404
        await world.sql("UPDATE issues SET archived_at=NULL WHERE id=:id", id=issue["id"])
        assert (await world.ben.get(page)).status_code == 200
        assert await publish(world.lead, "hidden") == 200
        assert (await world.ben.get(page)).status_code == 404

    run(monkeypatch, scenario)


@needs_database
def test_an_issue_marked_as_a_duplicate_shows_the_work_that_goes_on(monkeypatch):
    async def scenario(world):
        portal, (one, two) = await requests(world, {}, {})
        kept = (await decide(world, one, new(world, "Giữ"))).json()["data"]["parts"][0]
        extra = (await decide(world, two, new(world, "Trùng"))).json()["data"]["parts"][0]
        ids = [kept["item"]["id"], extra["item"]["id"]]
        assert (await world.lead.post(world.manage("/items/visibility"), json={"itemIds": ids, "visibility": "published"})).status_code == 200
        await move(world, kept["issue"]["id"], "STARTED")
        await move(world, extra["issue"]["id"], "CANCELED")
        await world.sql("UPDATE issues SET duplicate_of_id=:kept WHERE id=:id", kept=kept["issue"]["id"], id=extra["issue"]["id"])
        base = f"/api/v1/intake/portals/{portal['id']}"
        page = (await world.ben.get(f"{base}/items/2")).json()["data"]
        assert (page["status"], page["duplicateOf"]) == ("in_progress", 1)
        assert (await world.ann.get(f"{base}/mine/2")).json()["data"]["status"] == "in_progress"
        rows = (await world.lead.get(world.manage("/items"))).json()
        assert (rows["meta"]["total"], [row["needsNote"] for row in rows["data"]]) == (2, [False, False])
        assert (await world.ann.get(world.manage("/items"))).status_code == 403

    run(monkeypatch, scenario)
