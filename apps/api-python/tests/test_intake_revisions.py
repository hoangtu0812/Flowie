"""Changing a sent request: who may, what the history keeps, and what stays as it was (DTD-2297).

VI: Sửa yêu cầu đã gửi: ai được sửa, lịch sử giữ gì, và những gì không đổi theo (DTD-2297).
"""

from tests.test_intake_mcp import agent
from tests.test_intake_portal import (
    PNG,
    Storage,
    join,
    needs_database,
    post,
    run,
)
from tests.test_intake_triage import decide, move, new, requests

PDF = b"%PDF-1.7"


def change(content, revision=1, keep=(), **values):
    return post(content, revision=str(revision), keepFiles=list(keep), **values)


def picture(file_id):
    return f"![a](/api/v1/attachments/{file_id}/preview)"


@needs_database
def test_every_version_stays_readable_for_the_sender_and_the_team_only(monkeypatch):
    async def scenario(world):
        portal, (submission,) = await requests(world, {"content": "Một ![a](upload:p)", "files": [("p", "a.png", PNG), ("d", "b.pdf", PDF)]})
        await join(world.ben, portal)
        mine = f"/api/v1/intake/portals/{portal['id']}/mine/1"
        team = world.manage(f"/submissions/{submission}")
        before = (await world.ann.get(mine)).json()["data"]
        old, document = (item["id"] for item in before["files"])
        assert (before["canEdit"], before["revision"]) == (True, 1)
        assert (await world.ann.get(f"{mine}/revisions")).json()["data"] == []

        # Nothing changed, so there is no new version. VI: Không đổi gì nên không có bản mới.
        same = await world.ann.put(mine, **change(f"Một {picture(old)}", keep=[old, document]))
        assert same.status_code == 200 and same.json()["data"]["revision"] == 1, same.text

        # A message's files are not the request's. VI: Tệp của tin nhắn không phải tệp của yêu cầu.
        answered = (await world.ann.post(f"{mine}/messages", **post("", files=[("m", "m.pdf", PDF)]))).json()["data"]
        attached = answered["messages"][0]["files"][0]["id"]
        assert (await world.ann.put(mine, **change("Hai", keep=[attached]))).status_code == 409

        edited = await world.ann.put(mine, **change(f"Hai {picture(old)} ![c](upload:n)", keep=[old], files=[("n", "c.png", PNG)], department=""))
        assert edited.status_code == 200, edited.text
        now = edited.json()["data"]
        assert (now["number"], now["createdAt"], now["status"], now["department"], now["revision"]) == (1, before["createdAt"], "pending", None, 2)
        assert [item["filename"] for item in now["files"]] == ["a.png", "c.png"] and len(now["messages"][0]["files"]) == 1

        latest = await world.member.put(team, **change("Ba", revision=2, department="CNTT"))
        assert latest.status_code == 200, latest.text
        assert (latest.json()["data"]["revision"], latest.json()["data"]["editedAfterTriage"], latest.json()["data"]["files"]) == (3, False, [])

        names = (await world.member.get(world.manage(f"/submissions/{submission}/revisions"))).json()["data"]
        assert [(item["number"], item["author"], item["byTeam"], item["department"], [file["filename"] for file in item["files"]]) for item in names] == [
            (3, "Member", True, "CNTT", []), (2, "Ann", False, None, ["a.png", "c.png"]), (1, "Ann", False, "Kế toán", ["a.png", "b.pdf"])]
        assert names[2]["content"] == before["content"] and names[2]["createdAt"] == before["createdAt"]
        own = await world.ann.get(f"{mine}/revisions")
        assert [(item["author"], item["mine"], item["byTeam"]) for item in own.json()["data"]] == [(None, False, True), (None, True, False), (None, True, False)]
        assert "Member" not in own.text and world.people["member"]["id"] not in own.text
        # The sender reads that the team changed it. VI: Người gửi đọc được là team đã sửa.
        assert (await world.ann.get(mine)).json()["data"]["messages"][-1]["event"] == "edited"

        # Files of old versions open for both sides and for nobody else.
        # VI: Tệp của bản cũ mở được cho cả hai phía và không ai khác.
        for client, status in ((world.ann, 200), (world.member, 200), (world.ben, 404), (world.colleague, 404)):
            assert (await client.get(f"/api/v1/attachments/{old}/preview")).status_code == status
        assert (await world.ben.get(f"{mine}/revisions")).status_code == 404
        assert (await world.colleague.get(world.manage(f"/submissions/{submission}/revisions"))).status_code == 404

    run(monkeypatch, scenario)


@needs_database
def test_who_may_change_a_request_and_when(monkeypatch):
    async def scenario(world):
        portal, (submission,) = await requests(world, {"content": "Một"})
        await join(world.ben, portal)
        mine = f"/api/v1/intake/portals/{portal['id']}/mine/1"
        team = world.manage(f"/submissions/{submission}")
        assert (await world.ben.put(mine, **change("x"))).status_code == 404
        assert (await world.viewer.put(team, **change("x"))).status_code == 403
        assert (await world.guest.put(team, **change("x"))).status_code == 403
        assert (await world.colleague.put(team, **change("x"))).status_code == 404

        # Two people opened version 1: the first save wins, the other is told and leaves no file.
        # VI: Hai người cùng mở bản 1: người lưu trước thắng, người sau được báo và không để lại tệp.
        assert (await world.member.put(team, **change("Của team"))).status_code == 200
        late = await world.ann.put(mine, **change("Của người gửi", files=[("p", "a.png", PNG)]))
        assert late.status_code == 409 and "reload" in late.json()["message"] and Storage.objects == {}
        assert (await world.ann.get(mine)).json()["data"]["content"] == "Của team"

        # A question stays open: an edit is not an answer. VI: Câu hỏi vẫn chờ: sửa bài không phải trả lời.
        await world.sql("UPDATE intake_submissions SET state='waiting', waiting_since=now() WHERE id=:id", id=submission)
        kept = await world.ann.put(mine, **change("Hai", revision=2))
        assert kept.json()["data"]["status"] == "needs_info"

        for state in ("withdrawn", "resolved"):
            if state == "resolved":
                await world.sql("UPDATE intake_submissions SET state='reviewing' WHERE id=:id", id=submission)
                assert (await decide(world, submission, {"part": "Hai", "action": "close", "outcome": "invalid", "explanation": "Không phải lỗi"})).status_code == 200
            else:
                await world.sql("UPDATE intake_submissions SET state='withdrawn' WHERE id=:id", id=submission)
            assert (await world.ann.get(mine)).json()["data"]["canEdit"] is False
            assert (await world.ann.put(mine, **change("Ba", revision=3))).status_code == 409
            assert (await world.member.put(team, **change("Ba", revision=3))).status_code == 409
        await world.member.post(world.manage(f"/submissions/{submission}/reopen"))
        assert (await world.member.put(team, **change("Ba", revision=3))).status_code == 200

    run(monkeypatch, scenario)


@needs_database
def test_an_edit_after_triage_changes_no_issue_and_sends_the_agent_back_to_read(monkeypatch):
    async def scenario(world):
        portal, (submission, _) = await requests(world, {"content": "Lỗi ![a](upload:p)", "files": [("p", "a.png", PNG)]}, {"content": "Khác"})
        mine = f"/api/v1/intake/portals/{portal['id']}/mine/1"
        shot = (await world.ann.get(mine)).json()["data"]["files"][0]["id"]
        done = await decide(world, submission, new(world, "Lỗi", public={"title": "Lỗi", "body": "Chữ", "attachmentIds": [shot]}))
        part = done.json()["data"]["parts"][0]
        before = await world.sql("SELECT title, description, version FROM issues WHERE id=:id", id=part["issue"]["id"])
        ai = await agent(world)
        read = await ai("get_intake_submission", submissionId=submission)

        async def notices():
            rows = (await world.member.get(f"/api/v1/notifications?workspaceId={world.workspace}")).json()["data"]
            return [row["data"]["message"] for row in rows if row["type"] == "intake.edited"]

        assert (await world.ann.put(mine, **change("Lỗi, không còn ảnh"))).status_code == 200
        assert (await world.ann.put(mine, **change("Lỗi, viết lại", revision=2))).status_code == 200
        assert await notices() == ["edited a request"]

        assert await world.sql("SELECT title, description, version FROM issues WHERE id=:id", id=part["issue"]["id"]) == before
        detail = (await world.member.get(world.manage(f"/submissions/{submission}"))).json()["data"]
        listed = (await world.member.get(world.manage("/submissions"))).json()["data"]
        assert detail["editedAfterTriage"] and {row["number"]: row["editedAfterTriage"] for row in listed} == {1: True, 2: False}
        stale = await ai.refused("triage_intake_submission", 409, True, submissionId=submission, expectedVersion=read["version"], results=[new(world, "Lỗi", position=1)])
        assert "Read it again" in stale.message
        again = await ai("get_intake_submission", submissionId=submission, includeImages=True)
        assert (again["content"], again["files"], again["images"]) == ("Lỗi, viết lại", [], [])

        # The public item keeps the picture it already shows. VI: Việc công khai giữ ảnh nó đang hiện.
        item = (await world.member.get(world.manage(f"/items/{part['item']['id']}"))).json()["data"]
        assert [row["id"] for row in item["files"]] == [shot] == [row["id"] for row in item["pictures"]]
        await move(world, part["issue"]["id"], "COMPLETED")
        assert (await world.ann.put(mine, **change("Sau khi xong", revision=3))).status_code == 409

    run(monkeypatch, scenario)
