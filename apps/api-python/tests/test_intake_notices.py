"""What Flowie tells people about a request without being asked (DTD-1880): emails to its sender, and
reminders to the team.

VI: Những gì Flowie tự báo về một yêu cầu (DTD-1880): email cho người gửi, và lời nhắc cho team.
"""

from dataclasses import replace
from datetime import datetime
from unittest.mock import AsyncMock

import pytest

from app.modules.intake.email import intake_email, milestone
from app.modules.intake.notices import send_notices
from app.modules.notifications.delivery_worker import deliver_one
from tests.test_intake_portal import needs_database, run
from tests.test_intake_triage import decide, new, requests


def part(outcome, category="UNSTARTED", note=None, proposed=False):
    return {"outcome": outcome, "category": category, "close_note": note, "proposed": proposed}


@pytest.mark.parametrize(
    ("state", "results", "expected"),
    [
        ("new", [], None),
        ("reviewing", [part("invalid", proposed=True)], None),
        ("withdrawn", [], None),
        ("resolved", [], None),
        ("resolved", [part("created")], "accepted"),
        ("resolved", [part("created", "STARTED"), part("invalid")], "accepted"),
        ("resolved", [part("created", "COMPLETED")], "done"),
        ("resolved", [part("created", "CANCELED")], None),
        ("resolved", [part("created", "CANCELED", "Không làm nữa")], "closed"),
        ("resolved", [part("invalid")], "closed"),
        ("resolved", [part("invalid"), part("out_of_scope")], "closed"),
        ("resolved", [part("duplicate", "STARTED")], "duplicate"),
        ("resolved", [part("duplicate", "CANCELED")], "duplicate"),
        ("resolved", [part("duplicate", "COMPLETED"), part("duplicate")], "duplicate"),
        ("resolved", [part("duplicate", "COMPLETED"), part("duplicate", "CANCELED", "Không làm")], "done"),
        ("resolved", [part("duplicate", "CANCELED", "Không làm")], "closed"),
    ],
)
def test_only_some_points_are_worth_an_email(state, results, expected):
    assert milestone(state, results, None) == expected


def test_every_question_is_announced():
    first, second = (milestone("waiting", [], datetime(2026, 12, 24, hour)) for hour in (8, 9))
    assert first and second and first != second and first.startswith("question:")


def test_an_email_says_where_to_look_and_nothing_else():
    subject, body = intake_email({"data": '{"milestone": "closed"}', "intake_number": 7, "intake_portal": "Khảo\nsát", "intake_portal_id": "p1"}, "https://poc.test/flowie")
    assert subject == "[YC-7] Khảo sát"
    assert "Yêu cầu YC-7 đã đóng" in body and "https://poc.test/flowie/intake/p1/mine/7" in body


class Mail:
    """Runs the job and the email queue once, and returns what each address received.
    VI: Chạy job và hàng đợi email một lượt, trả về mỗi địa chỉ đã nhận gì.
    """

    def __init__(self, world):
        self.world = world
        self.settings = replace(world.plain, smtp_host="localhost", smtp_from="flowie@example.test")

    async def __call__(self):
        # Signing in with Microsoft marks the address as verified. VI: Đăng nhập Microsoft thì địa chỉ được đánh dấu đã xác minh.
        await self.world.sql("UPDATE users SET email_verified_at = now() WHERE id = ANY(:ids)", ids=[person["id"] for person in self.world.people.values()])
        await send_notices(self.world.factory)
        sent = AsyncMock()
        queued = await self.world.sql("SELECT n.id FROM notification_email_deliveries e JOIN notifications n ON n.id = e.notification_id WHERE n.workspace_id = :id AND e.delivered_at IS NULL AND e.failed_at IS NULL ORDER BY n.created_at", id=self.world.workspace)
        for (notification,) in queued:
            await deliver_one(self.world.factory, self.settings, send=sent, notification_id=notification)
        return [(call.args[1]["To"], call.args[1].get_content().splitlines()[0]) for call in sent.await_args_list]


async def issue_status(world, issue_id, category):
    await world.sql(
        "UPDATE issues SET status_id = (SELECT id FROM issue_statuses WHERE workspace_id = :workspace AND category = CAST(:category AS \"IssueStatusCategory\") ORDER BY team_id NULLS LAST LIMIT 1), canceled_at = CASE WHEN :category = 'CANCELED' THEN now() AT TIME ZONE 'UTC' END WHERE id = :id",
        workspace=world.workspace, category=category, id=issue_id)


@needs_database
def test_a_sender_is_told_once_at_every_point_and_can_switch_it_off(monkeypatch):
    async def scenario(world):
        portal, (first, second) = await requests(world, {"content": "Lỗi bí mật"}, {"content": "Hai"})
        mail, ann = Mail(world), world.people["ann"]["email"]
        portal_url = f"/api/v1/intake/portals/{portal['id']}"
        assert await mail() == []

        async def ask():
            await world.member.post(world.manage(f"/submissions/{first}/messages"), data={"kind": "question", "content": "Trình duyệt nào?"})

        await ask()
        asked = (ann, "Team cần bạn bổ sung thông tin cho yêu cầu YC-1.")
        assert await mail() == [asked] and await mail() == []
        await ask()
        assert await mail() == [asked]

        await decide(world, first, new(world, "Một"))
        ((issue, item),) = await world.sql("SELECT issue_id, id FROM intake_items WHERE portal_id=:id", id=portal["id"])
        await decide(world, second, {"part": "Hai", "action": "duplicate", "issueId": issue})
        told = await mail()
        assert sorted(line for _, line in told) == ["Yêu cầu YC-1 đã được tiếp nhận.", "Yêu cầu YC-2 trùng với việc đã có người báo trước. Bạn theo dõi được tiến độ của việc đó."]
        await issue_status(world, issue, "STARTED")
        assert await mail() == []
        await issue_status(world, issue, "COMPLETED")
        assert sorted(line for _, line in await mail()) == ["Yêu cầu YC-1 đã xong.", "Yêu cầu YC-2 đã xong."]
        # Working on it again is not news; finishing it again is. VI: Làm lại thì không báo; xong lần nữa thì báo.
        await issue_status(world, issue, "STARTED")
        assert await mail() == []
        await issue_status(world, issue, "COMPLETED")
        assert "Yêu cầu YC-1 đã xong." in [line for _, line in await mail()]

        # The email is no Inbox entry, and nobody outside sees one. VI: Email không thành mục Inbox.
        for client in (world.member, world.colleague):
            inbox = (await client.get(f"/api/v1/notifications?workspaceId={world.workspace}")).text
            assert "intake.email" not in inbox

        world.app.state.settings = replace(world.app.state.settings, smtp_host="localhost", smtp_from="flowie@example.test")
        assert (await world.ann.get(portal_url)).json()["data"]["emailEnabled"] is True
        assert (await world.member.get(portal_url)).json()["data"]["emailEnabled"] is None
        assert (await world.member.patch(f"{portal_url}/me", json={"emailEnabled": False})).status_code == 404
        assert (await world.ann.patch(f"{portal_url}/me", json={"emailEnabled": False})).json() == {"data": {"emailEnabled": False}}
        assert (await world.ann.get(portal_url)).json()["data"]["emailEnabled"] is False
        await ask()
        await world.member.post(world.manage(f"/submissions/{first}/reopen"))
        await ask()
        assert await mail() == []
        # Switching it on later brings no old news. VI: Bật lại sau đó không gửi tin cũ.
        await world.ann.patch(f"{portal_url}/me", json={"emailEnabled": True})
        assert await mail() == []

    run(monkeypatch, scenario)


@needs_database
def test_switching_off_or_leaving_stops_an_email_already_waiting(monkeypatch):
    async def scenario(world):
        portal, (first,) = await requests(world, {"content": "Một"})
        mail = Mail(world)
        await world.member.post(world.manage(f"/submissions/{first}/messages"), data={"kind": "question", "content": "Gì?"})
        await send_notices(world.factory)
        await world.sql("UPDATE intake_participants SET removed_at = now() WHERE portal_id = :id", id=portal["id"])
        assert await mail() == []
        # An answer from long before the job existed is not announced. VI: Câu trả lời có từ trước khi có job thì không báo.
        await world.sql("UPDATE intake_participants SET removed_at = NULL WHERE portal_id = :id", id=portal["id"])
        await world.sql("UPDATE intake_submissions SET notified_status = NULL, updated_at = updated_at - interval '2 days' WHERE id = :id", id=first)
        assert await mail() == []

    run(monkeypatch, scenario)


@needs_database
def test_the_team_is_reminded_once_of_a_canceled_issue_without_a_reason(monkeypatch):
    async def scenario(world):
        portal, (first,) = await requests(world, {"content": "Một"})
        await decide(world, first, new(world, "Một"))
        ((issue, item),) = await world.sql("SELECT issue_id, id FROM intake_items WHERE portal_id=:id", id=portal["id"])
        mail = Mail(world)
        await mail()
        await issue_status(world, issue, "CANCELED")
        assert await mail() == [] and await mail() == []

        async def reminders():
            return await world.sql("SELECT user_id, data->>'entityPath' FROM notifications WHERE workspace_id=:id AND type='intake.needs_reason'", id=world.workspace)

        told = await reminders()
        assert world.people["member"]["id"] in {user for user, _ in told} and world.people["ann"]["id"] not in {user for user, _ in told}
        assert {path for _, path in told} == {f"/intake?tab=items&item={item}"} and len(told) == len({user for user, _ in told})
        # Clearing the Inbox does not bring the reminder back. VI: Dọn Inbox không làm lời nhắc quay lại.
        await world.sql("DELETE FROM notifications WHERE workspace_id=:id AND type='intake.needs_reason'", id=world.workspace)
        await mail()
        assert await reminders() == []

        mine = (await world.ann.get(f"/api/v1/intake/portals/{portal['id']}/mine/1")).json()["data"]
        assert mine["status"] == "reviewing" and "needs_reason" not in str(mine)
        team = (await world.member.get(world.manage(f"/submissions/{first}"))).json()["data"]
        assert (team["messages"][-1]["event"], team["messages"][-1]["author"]) == ("needs_reason", None)

        ((version,),) = await world.sql("SELECT version FROM intake_items WHERE id=:id", id=item)
        saved = await world.member.patch(world.manage(f"/items/{item}"), json={"title": "Một", "body": "", "attachmentIds": [], "closeNote": "Hết ngân sách", "expectedVersion": version})
        assert saved.status_code == 200, saved.text
        assert await mail() == [(world.people["ann"]["email"], "Yêu cầu YC-1 đã đóng, kèm lời giải thích của team.")]
        # Canceled once more later, the team is reminded again. VI: Sau này bị huỷ lần nữa thì team được nhắc lại.
        await world.sql("UPDATE intake_items SET close_note = NULL WHERE id=:id", id=item)
        await issue_status(world, issue, "STARTED")
        await issue_status(world, issue, "CANCELED")
        await mail()
        assert await reminders()

    run(monkeypatch, scenario)


@needs_database
def test_the_way_between_an_issue_and_its_public_item_is_the_teams(monkeypatch):
    async def scenario(world):
        portal, (first,) = await requests(world, {"content": "Một"})
        await decide(world, first, new(world, "Một"))
        ((issue, item, identifier),) = await world.sql("SELECT it.issue_id, it.id, i.identifier FROM intake_items it JOIN issues i ON i.id = it.issue_id WHERE it.portal_id=:id", id=portal["id"])
        of_issue = world.manage(f"/issues/{issue}/item")
        found = (await world.member.get(of_issue)).json()["data"]
        assert (found["id"], found["number"], found["visibility"], found["submissions"]) == (item, 1, "draft", [{"id": first, "number": 1}])
        assert (await world.colleague.get(of_issue)).json() == {"data": None} == (await world.member.get(world.manage("/issues/none/item"))).json()
        to_issue = f"/api/v1/intake/manage/portals/{portal['id']}/items/1/issue"
        assert (await world.member.get(to_issue)).json()["data"]["path"].endswith(f"/issue/{identifier}")
        for client in (world.ann, world.ben, world.colleague):
            assert (await client.get(to_issue)).json() == {"data": None}

    run(monkeypatch, scenario)
