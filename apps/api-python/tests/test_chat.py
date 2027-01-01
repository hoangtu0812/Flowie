"""Chat between people, over HTTP: who may read what, and the main actions.

VI: Chat giữa người với người, qua HTTP: ai được đọc gì, và các thao tác chính.
"""
import asyncio
import os
from contextlib import asynccontextmanager

import httpx
import pytest
from sqlalchemy import text

from app.core.clock import utcnow
from app.core.config import Settings
from app.core.identifiers import cuid
from app.db.session import get_session
from app.main import create_app
from app.modules.attachments import api as attachments_api
from app.modules.chat import api as chat_api
from app.modules.identity.auth import current_user
from app.modules.notifications.outbox import process_one
from app.modules.work_items.issue_search import NORMALIZED, VIETNAMESE
from app.services.notification_events import notification_hub
from tests.seeded_workspace import seeded_workspace

pytestmark = pytest.mark.skipif(not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database is not configured")
CHAT = "/api/v1/chat"


class FakeStorage:
    objects: dict = {}

    def __init__(self, _settings):
        pass

    async def put(self, key, body, _content_type):
        self.objects[key] = body

    async def get(self, key):
        return self.objects[key]

    async def delete(self, key):
        self.objects.pop(key, None)


class Socket:
    def __init__(self):
        self.events = []

    async def accept(self):
        pass

    async def send_json(self, payload):
        self.events.append(payload)


class Person:
    """One signed-in person: their HTTP calls and the events their open app received.
    VI: Một người đã đăng nhập: các lời gọi HTTP và những sự kiện app đang mở của họ nhận được.
    """

    def __init__(self, client, user):
        self.client, self.user, self.id, self.socket = client, user, user["id"], Socket()

    async def call(self, method, path, status=200, **kwargs):
        response = await self.client.request(method, path if path.startswith("/api") else CHAT + path, headers={"x-test-user": self.id}, **kwargs)
        assert response.status_code == status, f"{method} {path}: {response.status_code} {response.text}"
        return response.json() if "json" in response.headers.get("content-type", "") else response

    async def send(self, conversation, content="", status=200, **fields):
        answer = await self.call("POST", f"/conversations/{conversation}/messages", status, json={"content": content, **fields})
        return answer.get("data")

    def take(self):
        events, self.socket.events = self.socket.events, []
        return events


@asynccontextmanager
async def chat_world(monkeypatch):
    monkeypatch.setattr(attachments_api, "MinioStorage", FakeStorage)
    monkeypatch.setattr(chat_api, "MinioStorage", FakeStorage)
    monkeypatch.setattr(FakeStorage, "objects", {})
    async with seeded_workspace() as (factory, workspace, member):
        async with factory() as db:
            seed, admin = await workspace(db, "Admin")
            ws = seed["workspace_id"]
            an = await member(db, ws, team=seed["team_id"], name="Nguyễn Minh Ân")
            binh = await member(db, ws, name="Trần Quốc Bình")
            chi = await member(db, ws, name="Lê Thu Chi")
            viewer = await member(db, ws, role="ADMIN_VIEWER", name="Viewer")
            foreign_seed, foreigner = await workspace(db, "Foreigner")
            await db.commit()
        seed["foreign"] = foreign_seed
        app = create_app(Settings.from_environment())
        people = {user["id"]: user for user in (admin, an, binh, chi, viewer, foreigner)}

        async def session():
            async with factory() as db:
                yield db

        from fastapi import Request

        async def signed_in(request: Request):
            return people[request.headers["x-test-user"]]

        app.dependency_overrides[get_session] = session
        app.dependency_overrides[current_user] = signed_in
        app.state.session_factory = factory
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as client:
            cast = [Person(client, user) for user in people.values()]
            for person in cast[:-1]:
                await notification_hub.connect(ws, person.id, person.socket)
            try:
                yield factory, seed, cast
            finally:
                for person in cast[:-1]:
                    notification_hub.disconnect(ws, person.id, person.socket)


def scenario(function):
    def run(monkeypatch):
        async def main():
            async with chat_world(monkeypatch) as (factory, seed, cast):
                await function(factory, seed, *cast)
        asyncio.run(main())
    run.__name__ = function.__name__
    return run


async def membership(factory, ws, *people, status="ACTIVE", team=None):
    """Puts people into a workspace, or changes their state in it. VI: Đưa người vào workspace, hoặc đổi trạng thái của họ ở đó."""
    async with factory() as db:
        for person in people:
            await db.execute(text("""INSERT INTO workspace_members(id,workspace_id,user_id,status,role,created_at,updated_at)
                VALUES (:id,:ws,:user,CAST(:status AS "WorkspaceMemberStatus"),'MEMBER',:now,:now)
                ON CONFLICT (workspace_id,user_id) DO UPDATE SET status=EXCLUDED.status"""), {"id": cuid(), "ws": ws, "user": person.id, "status": status, "now": utcnow()})
            if team:
                await db.execute(text("INSERT INTO team_members(team_id,user_id,role) VALUES (:team,:user,'MEMBER')"), {"team": team, "user": person.id})
        await db.commit()


async def group(owner, ws, *others, name="Phát hành Flowie"):
    return (await owner.call("POST", "/conversations", json={"workspaceId": ws, "userIds": [person.id for person in others], "name": name}))["data"]


async def issue(factory, seed, *, title, team=True):
    async with factory() as db:
        number = (await db.execute(text("SELECT count(*)+1 FROM issues WHERE workspace_id=:ws"), {"ws": seed["workspace_id"]})).scalar_one()
        row = {"id": cuid(), "identifier": f"CHT-{number}"}
        await db.execute(text("""INSERT INTO issues(id,workspace_id,team_id,number,identifier,title,status_id,creator_id,created_at,updated_at)
            SELECT :id,:ws,CAST(:team AS text),:number,:identifier,:title,
                (SELECT id FROM issue_statuses WHERE workspace_id=:ws ORDER BY position LIMIT 1),
                (SELECT user_id FROM workspace_members WHERE workspace_id=:ws AND role='OWNER' LIMIT 1),:now,:now"""),
            {**row, "ws": seed["workspace_id"], "team": seed["team_id"] if team else None, "number": number, "title": title, "now": utcnow()})
        await db.commit()
    return row


@scenario
async def test_only_members_reach_a_conversation_by_any_route(factory, seed, admin, an, binh, chi, viewer, foreigner):
    ws = seed["workspace_id"]
    room = (await group(an, ws, binh, chi))["id"]
    file = (await an.call("POST", f"/conversations/{room}/files", files={"file": ("secret.txt", b"secret", "text/plain")}))["data"]
    # A file not sent yet opens only for whoever uploaded it.
    # VI: Tệp chưa gửi chỉ mở được với người đã tải lên.
    assert (await an.call("GET", f"/api/v1/attachments/{file['id']}/download")).content == b"secret"
    await binh.call("GET", f"/api/v1/attachments/{file['id']}/download", 404)
    await binh.send(room, "mine now", 400, attachmentIds=[file["id"]])
    message = await an.send(room, "Mật khẩu nằm ở đây", attachmentIds=[file["id"]], mentionIds=[binh.id])
    assert (await binh.call("GET", f"/api/v1/attachments/{file['id']}/download")).content == b"secret"

    # The workspace owner, a read-only administrator and someone from another workspace: same refusals.
    # VI: Chủ workspace, admin chỉ đọc và người của workspace khác: bị từ chối như nhau.
    one, body = f"/conversations/{room}", {"content": "x"}
    for outsider in (admin, viewer, foreigner):
        for method, path, extra in [
            ("GET", one, {}), ("PATCH", one, {"json": {"name": "x"}}), ("PUT", one + "/mute", {"json": {"muted": True}}),
            ("POST", one + "/members", {"json": {"userIds": [outsider.id]}}), ("DELETE", f"{one}/members/{binh.id}", {}),
            ("DELETE", f"{one}/members/{outsider.id}", {}), ("GET", one + "/messages", {}), ("POST", one + "/messages", {"json": body}),
            ("POST", one + "/read", {"json": {"seq": 1}}), ("POST", one + "/typing", {}), ("GET", one + "/files", {}),
            ("POST", one + "/files", {"files": {"file": ("a.txt", b"a", "text/plain")}}), ("GET", one + "/issues", {}),
            ("GET", f"/messages/{message['id']}", {}), ("PATCH", f"/messages/{message['id']}", {"json": body}), ("DELETE", f"/messages/{message['id']}", {}),
            ("POST", f"/messages/{message['id']}/reactions/toggle", {"json": {"emoji": "👍"}}), ("POST", f"/messages/{message['id']}/issues", {"json": {"issueId": "x"}}),
            ("GET", f"/api/v1/attachments/{file['id']}", {}), ("GET", f"/api/v1/attachments/{file['id']}/download", {}),
            ("GET", f"/api/v1/attachments/{file['id']}/preview", {}), ("DELETE", f"/api/v1/attachments/{file['id']}", {}),
        ]:
            await outsider.call(method, path, 404, **extra)
        if outsider is foreigner:
            for path in ("/conversations", "/unread", "/search"):
                await outsider.call("GET", path, 403, params={"workspaceId": ws, "q": "mat khau"})
            await outsider.call("POST", "/conversations", 403, json={"workspaceId": ws, "userIds": [an.id]})
            continue
        assert (await outsider.call("GET", "/conversations", params={"workspaceId": ws}))["data"] == []
        assert (await outsider.call("GET", "/unread", params={"workspaceId": ws}))["data"] == {"messages": 0, "conversations": 0}
        for extra in ({}, {"conversationId": room}):
            found = (await outsider.call("GET", "/search", params={"workspaceId": ws, "q": "mat khau", **extra}))["data"]
            assert found == {"conversations": [], "messages": []}
        assert outsider.take() == []
    # Nothing about the chat reaches the audit log. VI: Không gì về chat đi vào nhật ký audit.
    async with factory() as db:
        assert (await db.execute(text("SELECT count(*) FROM audit_logs WHERE workspace_id=:ws AND metadata::text LIKE '%secret%'"), {"ws": ws})).scalar_one() == 0

    # Losing the workspace or the group ends access at once, also to files, search and live events.
    # VI: Mất workspace hoặc rời nhóm là mất quyền ngay, cả với tệp, tìm kiếm và sự kiện trực tiếp.
    async with factory() as db:
        await db.execute(text("UPDATE workspace_members SET status='SUSPENDED' WHERE workspace_id=:ws AND user_id=:user"), {"ws": ws, "user": chi.id})
        await db.commit()
    await an.call("DELETE", f"{one}/members/{binh.id}")
    binh.take(), chi.take()
    await an.send(room, "Mật khẩu mới")
    for gone in (binh, chi):
        assert gone.take() == []
        await gone.call("GET", one + "/messages", 404)
        await gone.call("GET", f"/api/v1/attachments/{file['id']}/download", 404)
    assert (await binh.call("GET", "/search", params={"workspaceId": ws, "q": "mat khau"}))["data"]["messages"] == []


@scenario
async def test_direct_chat_is_reused_and_stays_hidden_until_the_first_message(_factory, seed, _admin, an, binh, chi, _viewer, _foreigner):
    ws = seed["workspace_id"]

    async def open_with(person, *others, status=200):
        return await person.call("POST", "/conversations", status, json={"workspaceId": ws, "userIds": [other.id for other in others], "name": "ignored"})

    first = await open_with(an, binh)
    assert first["meta"]["created"] and first["data"]["kind"] == "direct" and first["data"]["name"] is None and first["data"]["ownerId"] is None
    room = first["data"]["id"]
    assert (await binh.call("GET", "/conversations", params={"workspaceId": ws}))["data"] == [] and binh.take() == []
    again = await open_with(binh, an, an, binh)
    assert again["data"]["id"] == room and not again["meta"]["created"]
    await open_with(an, an, status=400)
    await open_with(an, _foreigner, status=400)
    await an.send(room, "Chào Bình")
    [listed] = (await binh.call("GET", "/conversations", params={"workspaceId": ws}))["data"]
    assert (listed["unread"], listed["lastMessage"]["excerpt"], [person["name"] for person in listed["members"]]) == (1, "Chào Bình", [an.user["name"]])
    # A direct chat never grows into a group. VI: Chat riêng không bao giờ thành nhóm.
    await an.call("POST", f"/conversations/{room}/members", 400, json={"userIds": [chi.id]})
    await an.call("DELETE", f"/conversations/{room}/members/{an.id}", 400)
    await an.call("PATCH", f"/conversations/{room}", 400, json={"name": "x"})
    assert (await group(an, ws, binh, chi))["id"] != (await group(an, ws, binh, chi))["id"]


@scenario
async def test_group_membership_ownership_and_history(_factory, seed, admin, an, binh, chi, _viewer, _foreigner):
    ws = seed["workspace_id"]
    data = await group(an, ws, binh)
    assert data["kind"] == "direct"
    data = await group(an, ws, binh, chi)
    room, one = data["id"], f"/conversations/{data['id']}"
    assert data["ownerId"] == an.id and data["memberCount"] == 3
    # Groups in common with someone: the direct chat and other people's groups stay out.
    # VI: Nhóm chung với một người: không gồm chat riêng và nhóm không có người đó.
    shared = [(await an.call("GET", f"/conversations?workspaceId={ws}&withUserId={person.id}"))["data"] for person in (chi, admin)]
    assert [[item["id"] for item in found] for found in shared] == [[room], []]
    await an.send(room, "Tin cũ")
    assert (await binh.call("PATCH", one, json={"name": "  Tên mới "}))["data"]["name"] == "Tên mới"
    # Anyone adds people; the newcomer reads what came before and has nothing unread.
    # VI: Ai cũng thêm người được; người mới đọc được tin trước đó và không có tin chưa đọc.
    await binh.call("POST", one + "/members", json={"userIds": [admin.id, chi.id]})
    assert [event["type"] for event in admin.take()] == ["chat.conversation.changed"]
    assert [m["content"] for m in (await admin.call("GET", one + "/messages"))["data"]] == ["Tin cũ"]
    assert (await admin.call("GET", one))["data"]["unread"] == 0
    # Only the owner removes others, the workspace owner included.
    # VI: Chỉ chủ nhóm bớt được người khác, kể cả chủ workspace cũng không.
    await admin.call("DELETE", f"{one}/members/{chi.id}", 403)
    await an.call("DELETE", f"{one}/members/{chi.id}")
    assert chi.take()[-1] == {"type": "chat.conversation.removed", "workspaceId": ws, "conversationId": room}
    # The owner leaves: the person who has been there longest takes over, even if the owner returns.
    # VI: Chủ nhóm rời: người ở lâu nhất lên thay, kể cả khi chủ cũ quay lại.
    await an.call("DELETE", f"{one}/members/{an.id}")
    await an.call("GET", one, 404)
    assert (await admin.call("GET", one))["data"]["ownerId"] == binh.id
    await admin.call("POST", one + "/members", json={"userIds": [an.id]})
    assert (await an.call("GET", one))["data"]["ownerId"] == binh.id


@scenario
async def test_messages_edit_delete_reply_react_and_page(_factory, seed, _admin, an, binh, chi, _viewer, _foreigner):
    ws = seed["workspace_id"]
    room = (await group(an, ws, binh, chi))["id"]
    one = f"/conversations/{room}"
    await an.send(room, "   ", 400)
    key = {"clientKey": "phone-0001"}
    first = await an.send(room, "Trên Safari nút Load more bị lệch", **key)
    binh.take()
    # A retried send returns the same message and tells nobody again.
    # VI: Gửi lại trả về đúng tin cũ và không báo thêm cho ai.
    assert (await an.send(room, "Trên Safari nút Load more bị lệch", **key))["id"] == first["id"] and binh.take() == []
    reply = await binh.send(room, "Để mình tạo task", replyToId=first["id"])
    assert (reply["replyTo"]["excerpt"], reply["replyTo"]["authorName"], reply["seq"]) == (first["content"], an.user["name"], 2)
    other = (await group(an, ws, binh, chi, name="Khác"))["id"]
    await an.send(other, "x", 400, replyToId=first["id"])

    path = f"/messages/{first['id']}"
    await binh.call("PATCH", path, 403, json={"content": "x"})
    await binh.call("DELETE", path, 403)
    edited = (await an.call("PATCH", path, json={"content": "Nút Load more lệch"}))["data"]
    assert edited["content"] == "Nút Load more lệch" and edited["editedAt"]
    for person, count in ((binh, 1), (chi, 2), (chi, 1)):
        reactions = (await person.call("POST", path + "/reactions/toggle", json={"emoji": "👀"}))["data"]["reactions"]
        assert reactions[0]["count"] == count
    assert (reactions[0]["reacted"], reactions[0]["userIds"]) == (False, [binh.id])

    file = (await an.call("POST", f"{one}/files", files={"file": ("a.png", b"png", "image/png")}))["data"]
    with_file = await an.send(room, attachmentIds=[file["id"]])
    assert [item["filename"] for item in with_file["attachments"]] == ["a.png"]
    [listed] = (await chi.call("GET", one + "/files"))["data"]
    assert (listed["messageId"], listed["uploadedBy"]["id"]) == (with_file["id"], an.id)
    assert (await chi.call("GET", one + "/files", params={"before": file["id"]}))["data"] == []
    await an.call("DELETE", f"/api/v1/attachments/{file['id']}", 403)
    # Deleting empties the message for good, the quote of it and its file too.
    # VI: Xoá là xoá hẳn nội dung tin, cả phần trích dẫn và tệp của nó.
    gone = (await an.call("DELETE", f"/messages/{with_file['id']}"))["data"]
    assert gone["deletedAt"] and gone["attachments"] == [] and FakeStorage.objects == {}
    await an.call("DELETE", path)
    quote = (await binh.call("GET", f"/messages/{reply['id']}"))["data"]["replyTo"]
    assert quote["deleted"] and quote["excerpt"] == ""
    await an.call("PATCH", path, 400, json={"content": "back"})
    await binh.call("POST", path + "/reactions/toggle", 400, json={"emoji": "👀"})
    assert (await chi.call("GET", "/search", params={"workspaceId": ws, "q": "load more"}))["data"]["messages"] == []

    for number in range(4, 11):
        await an.send(room, f"tin {number}")

    async def page(**params):
        answer = await chi.call("GET", one + "/messages", params=params)
        return [m["seq"] for m in answer["data"]], answer["meta"]["hasOlder"], answer["meta"]["hasNewer"]

    assert await page(limit=3) == ([8, 9, 10], True, False)
    assert await page(limit=3, before=8) == ([5, 6, 7], True, True)
    assert await page(limit=3, before=3) == ([1, 2], False, True)
    assert await page(limit=3, after=8) == ([9, 10], True, False)
    assert await page(limit=4, around=5) == ([3, 4, 5, 6, 7, 8], True, True)
    await chi.call("GET", one + "/messages", 400, params={"before": 3, "after": 1})


@scenario
async def test_unread_seen_typing_mute_and_mentions(factory, seed, _admin, an, binh, chi, _viewer, _foreigner):
    ws = seed["workspace_id"]
    room = (await group(an, ws, binh, chi))["id"]
    one = f"/conversations/{room}"

    async def total(person):
        return (await person.call("GET", "/unread", params={"workspaceId": ws}))["data"]["messages"]

    await chi.call("PUT", one + "/mute", json={"muted": True})
    for person in (an, binh, chi):
        person.take()
    await an.send(room, "một")
    message = await an.send(room, "hai @Bình @Chi", mentionIds=[binh.id, chi.id])
    # Live events carry ids and flags, never the text.
    # VI: Sự kiện trực tiếp chỉ mang id và cờ, không bao giờ mang nội dung.
    event = {"type": "chat.message.created", "workspaceId": ws, "conversationId": room, "messageId": message["id"], "seq": 2, "authorId": an.id}
    assert binh.take()[-1] == {**event, "muted": False, "mentioned": True}
    assert chi.take()[-1] == {**event, "muted": True, "mentioned": True}
    assert (await total(an), await total(binh), await total(chi)) == (0, 2, 1)
    await an.send(room, "x", 400, mentionIds=[_admin.id])

    # The Inbox names the group and the sender, not the message; nothing goes to a shared channel.
    # VI: Inbox nêu nhóm và người gửi, không nêu nội dung; không gì đi ra kênh chung.
    async def inbox(person):
        return (await person.call("GET", "/api/v1/notifications", params={"workspaceId": ws, "unreadOnly": True}))["data"]

    [row] = await inbox(binh)
    assert (row["type"], row["entityId"], row["data"]["entityPath"]) == ("chat.mention", room, f"/chat/{room}?message={message['id']}")
    assert "hai" not in str(row["data"])
    async with factory() as db:
        outbox = (await db.execute(text("SELECT id, payload FROM notification_outbox WHERE workspace_id=:ws"), {"ws": ws})).all()
        assert (await db.execute(text("SELECT count(*) FROM outgoing_webhook_deliveries d JOIN outgoing_webhooks w ON w.id=d.webhook_id WHERE w.workspace_id=:ws"), {"ws": ws})).scalar_one() == 0
    assert len(outbox) == 1 and outbox[0].payload["discord_embed"] is None and outbox[0].payload["teams_cards"] == []
    # Chi leaves before delivery: the queued notice is dropped, as is the Inbox row.
    # VI: Chi rời trước khi giao: thông báo đang chờ bị bỏ, dòng trong Inbox cũng vậy.
    await chi.call("DELETE", f"{one}/members/{chi.id}")
    chi.take(), binh.take()
    await process_one(factory, outbox[0].id)
    assert [event["type"] for event in binh.take()] == ["notification.created"] and chi.take() == [] and await inbox(chi) == []

    # Only the people named by an edit are told. VI: Chỉ người được thêm khi sửa mới được báo.
    await an.call("PATCH", f"/messages/{message['id']}", json={"content": "hai sửa"})
    assert len(await inbox(binh)) == 1

    assert (await binh.call("POST", one + "/read", json={"seq": 99}))["data"]["lastReadSeq"] == 2
    assert an.take()[-1] == {"type": "chat.read", "workspaceId": ws, "conversationId": room, "userId": binh.id, "seq": 2}
    assert (await binh.call("POST", one + "/read", json={"seq": 1}))["data"]["lastReadSeq"] == 2 and an.take() == []
    assert await total(binh) == 0 and await inbox(binh) == []
    seen = {person["id"]: person["lastReadSeq"] for person in (await an.call("GET", one))["data"]["members"]}
    assert seen == {an.id: 2, binh.id: 2}
    binh.take()
    await binh.call("POST", one + "/typing")
    assert an.take() == [{"type": "chat.typing", "workspaceId": ws, "conversationId": room, "userId": binh.id}] and binh.take() == []


@scenario
async def test_task_cards_show_only_the_code_to_people_without_access(factory, seed, _admin, an, binh, chi, _viewer, _foreigner):
    # Ân is in the task's team; Bình and Chi are not. VI: Ân thuộc team của task; Bình và Chi thì không.
    ws = seed["workspace_id"]
    room = (await group(an, ws, binh, chi))["id"]
    one = f"/conversations/{room}"
    private, public = await issue(factory, seed, title="Kế hoạch mật"), await issue(factory, seed, title="Việc chung", team=False)
    message = await an.send(room, f"Xem https://flowie.test/ws/issue/{private['identifier']} và {public['identifier'].lower()}, không phải UTF-8")
    assert [(card["identifier"], card["title"]) for card in message["issues"]] == [(private["identifier"], "Kế hoạch mật"), (public["identifier"], "Việc chung")]
    hidden = {"identifier": private["identifier"], "accessible": False}
    for path, read in [
        (f"/messages/{message['id']}", lambda data: data["issues"][0]), (one + "/messages", lambda data: data[0]["issues"][0]),
        (one + "/issues", lambda data: {key: value for key, value in data[0].items() if key != "messageId"}),
    ]:
        answer = await binh.call("GET", path)
        assert read(answer["data"]) == hidden and "mật" not in str(answer)
    assert "mật" not in str(await binh.call("GET", "/search", params={"workspaceId": ws, "q": "flowie.test"}))
    # Typing the code of a task one cannot open gives no card, so codes cannot be probed.
    # VI: Gõ mã của task mình không mở được thì không có thẻ, nên không dò mã được.
    assert (await binh.send(room, private["identifier"]))["issues"] == []

    # A task made from a message: linked by id, only by someone who can open it, and kept by an edit.
    # VI: Task tạo từ tin nhắn: gắn theo id, chỉ người mở được task mới gắn được, và sửa tin vẫn giữ.
    note = await binh.send(room, "Nút bị lệch")
    await binh.call("POST", f"/messages/{note['id']}/issues", 404, json={"issueId": private["id"]})
    linked = (await an.call("POST", f"/messages/{note['id']}/issues", json={"issueId": private["id"]}))["data"]
    assert linked["issues"][0]["title"] == "Kế hoạch mật"
    edited = (await binh.call("PATCH", f"/messages/{note['id']}", json={"content": f"Nút lệch {public['identifier']}"}))["data"]
    assert [card["identifier"] for card in edited["issues"]] == [private["identifier"], public["identifier"]]
    assert (await binh.call("DELETE", f"/messages/{note['id']}"))["data"]["issues"] == []
    assert {card["identifier"] for card in (await chi.call("GET", one + "/issues"))["data"]} == {private["identifier"], public["identifier"]}


@scenario
async def test_search_finds_people_groups_and_text_without_marks(_factory, seed, _admin, an, binh, chi, viewer, _foreigner):
    ws = seed["workspace_id"]
    room = (await group(an, ws, binh, chi))["id"]
    direct = (await group(an, ws, binh))["id"]
    await an.send(room, "Để mai anh xem 100%")
    await an.send(direct, "Đề mai riêng")

    async def search(person, q, **extra):
        data = (await person.call("GET", "/search", params={"workspaceId": ws, "q": q, **extra}))["data"]
        return {item["id"] for item in data["conversations"]}, [item["content"] for item in data["messages"]]

    assert await search(an, "phat hanh") == ({room}, [])
    assert await search(an, "quoc binh") == ({room, direct}, [])
    assert await search(binh, "de mai") == (set(), ["Đề mai riêng", "Để mai anh xem 100%"])
    assert await search(binh, "de mai", conversationId=room) == (set(), ["Để mai anh xem 100%"])
    assert await search(chi, "de mai") == (set(), ["Để mai anh xem 100%"])
    assert (await search(chi, "0%"))[1] == ["Để mai anh xem 100%"] and (await search(chi, "9%"))[1] == []
    # Every letter with every mark and in both cases, and signs that mean something in a pattern are only signs.
    # VI: Mọi chữ với mọi dấu, cả hoa lẫn thường; các ký hiệu có nghĩa trong mẫu tìm thì vẫn chỉ là ký hiệu.
    await an.send(room, VIETNAMESE)
    assert (await search(an, NORMALIZED))[1] == (await search(an, VIETNAMESE.swapcase()))[1] == [VIETNAMESE]
    signs = r"***:[a-z]+ (x|y)? \d{2} ^a.b$ _50% 'q' c:\temp\new-1 😀"
    await an.send(room, signs)
    for one in (signs, *signs.split(), "\\d", "[a-z]", ".b$", "_50%", "TEMP\\NEW"):
        assert (await search(an, one))[1] == [signs], one
    for one in ("[a-c]", "a.c", "x|z", "\\w", "axb$"):
        assert (await search(an, one))[1] == [], one
    assert (await search(an, "ạ" * 200))[1] == []
    # A read-only administrator chats like anyone else. VI: Admin chỉ đọc vẫn chat như mọi người.
    assert (await viewer.send((await group(viewer, ws, an))["id"], "Chào"))["seq"] == 1


@scenario
async def test_one_list_for_every_workspace_of_a_person(factory, seed, admin, an, binh, chi, viewer, foreigner):
    # Ân and Bình are in both workspaces, Chi only in the first, the foreigner only in the second.
    # VI: Ân và Bình ở cả hai workspace, Chi chỉ ở workspace đầu, người lạ chỉ ở workspace sau.
    ws, far = seed["workspace_id"], seed["foreign"]["workspace_id"]
    await membership(factory, far, an, binh)
    near_room = (await group(an, ws, binh, chi))["id"]
    data = await group(an, far, binh, foreigner, name="Phát hành xa")
    far_room = data["id"]
    assert (data["workspaceId"], data["workspaceSlug"]) == (far, seed["foreign"]["slug"])
    await an.send(near_room, "Kế hoạch gần")
    file = (await an.call("POST", f"/conversations/{far_room}/files", files={"file": ("xa.txt", b"far", "text/plain")}))["data"]
    binh.take(), chi.take()
    message = await an.send(far_room, "Kế hoạch xa", attachmentIds=[file["id"]], mentionIds=[binh.id])

    async def sees(person, workspace, **extra):
        rows = (await person.call("GET", "/conversations", params={"workspaceId": workspace, **extra}))["data"]
        total = (await person.call("GET", "/unread", params={"workspaceId": workspace}))["data"]
        found = (await person.call("GET", "/search", params={"workspaceId": workspace, "q": "ke hoach"}))["data"]["messages"]
        names = (await person.call("GET", "/search", params={"workspaceId": workspace, "q": "phat hanh"}))["data"]["conversations"]
        return [row["id"] for row in rows], total, [(item["conversationId"], len(item["attachments"])) for item in found], {item["id"] for item in names}

    everything = [(far_room, 1), (near_room, 0)]
    for workspace in (ws, far):
        assert await sees(binh, workspace) == ([far_room, near_room], {"messages": 2, "conversations": 2}, everything, {far_room, near_room})
        assert [row["id"] for row in (await an.call("GET", "/conversations", params={"workspaceId": workspace, "withUserId": binh.id}))["data"]] == [far_room, near_room]
    assert await sees(chi, ws) == ([near_room], {"messages": 1, "conversations": 1}, everything[1:], {near_room})
    assert await sees(foreigner, far) == ([far_room], {"messages": 1, "conversations": 1}, everything[:1], {far_room})
    for outsider in (admin, viewer):
        assert await sees(outsider, ws) == ([], {"messages": 0, "conversations": 0}, [], set())
    # The open workspace is still checked, and a guessed id still finds nothing.
    # VI: Workspace đang mở vẫn được kiểm tra, và đoán id vẫn không ra gì.
    for path in ("/conversations", "/unread", "/search"):
        await chi.call("GET", path, 403, params={"workspaceId": far, "q": "ke hoach"})
    assert (await chi.call("GET", "/search", params={"workspaceId": ws, "q": "ke hoach", "conversationId": far_room}))["data"]["messages"] == []
    await chi.call("GET", f"/conversations/{far_room}", 404)

    # Bình has the first workspace open and hears of the second; Chi does not. Another open app hears it once.
    # VI: Bình đang mở workspace đầu vẫn nhận tin của workspace sau; Chi thì không. Một app khác đang mở nhận đúng một lần.
    event = {"type": "chat.message.created", "workspaceId": far, "conversationId": far_room, "messageId": message["id"], "seq": 1, "authorId": an.id, "muted": False, "mentioned": True}
    assert binh.take() == [event] and chi.take() == []
    second = Socket()
    await notification_hub.connect(far, binh.id, second)
    try:
        # Other notices stay in their own workspace. VI: Thông báo khác vẫn chỉ ở workspace của nó.
        async with factory() as db:
            waiting = (await db.execute(text("SELECT id FROM notification_outbox WHERE workspace_id=:ws"), {"ws": far})).scalars().all()
        for row in waiting:
            await process_one(factory, row)
        assert [item["type"] for item in second.events] == ["notification.created"] and binh.take() == []
        second.events.clear()
        await binh.call("POST", f"/conversations/{far_room}/read", json={"seq": 1})
        assert [item["type"] for item in second.events] == [item["type"] for item in binh.take()] == ["chat.read"]
    finally:
        notification_hub.disconnect(far, binh.id, second)

    # Losing the second workspace ends access from the first one as well.
    # VI: Mất workspace sau thì từ workspace đầu cũng mất quyền.
    await membership(factory, far, binh, status="SUSPENDED")
    await an.send(far_room, "Kế hoạch xa 2")
    assert binh.take() == []
    assert await sees(binh, ws) == ([near_room], {"messages": 1, "conversations": 1}, everything[1:], {near_room})
    await binh.call("GET", f"/conversations/{far_room}/messages", 404)
    await binh.call("GET", f"/api/v1/attachments/{file['id']}/download", 404)


@scenario
async def test_a_direct_chat_is_shared_by_every_workspace_of_the_two(factory, seed, _admin, an, binh, chi, _viewer, foreigner):
    ws, far = seed["workspace_id"], seed["foreign"]["workspace_id"]
    await membership(factory, far, an, binh, chi)

    async def open_in(person, workspace, other, status=200):
        answer = await person.call("POST", "/conversations", status, json={"workspaceId": workspace, "userIds": [other.id]})
        return answer["data"]["id"], answer["meta"]["created"]

    room, created = await open_in(an, ws, binh)
    assert created and await open_in(binh, far, an) == (room, False)
    # Opened from two workspaces at the same moment. VI: Cùng lúc mở từ hai workspace.
    both = await asyncio.gather(open_in(an, ws, chi), open_in(chi, far, an))
    assert both[0][0] == both[1][0] and sorted(item[1] for item in both) == [False, True]
    # Someone who shares no workspace that is open here cannot be reached. VI: Người không ở workspace đang mở thì không nhắn được.
    await an.call("POST", "/conversations", 400, json={"workspaceId": ws, "userIds": [foreigner.id]})
    await chi.call("POST", "/conversations", 403, json={"workspaceId": "missing", "userIds": [an.id]})

    # The workspace it was opened from later has a row of its own, whose id leads to the same chat everywhere.
    # VI: Workspace mở nó sau này có một dòng riêng, và id của dòng đó ở đâu cũng dẫn tới cùng cuộc trò chuyện.
    async with factory() as db:
        rows = (await db.execute(text("SELECT id, workspace_id, merged_into_id FROM chat_conversations WHERE direct_key=:key ORDER BY created_at"),
            {"key": ":".join(sorted((an.id, binh.id)))})).all()
    assert [tuple(row)[1:] for row in rows] == [(ws, None), (far, room)]
    old = f"/conversations/{rows[1].id}"
    an.take(), binh.take()
    file = (await binh.call("POST", old + "/files", files={"file": ("a.txt", b"a", "text/plain")}))["data"]
    message = await binh.send(rows[1].id, "Qua id cũ", attachmentIds=[file["id"]])
    assert message["conversationId"] == room and {event["conversationId"] for event in an.take()} == {room}
    # Apps keep what they show by the id they asked for, so the answer has that id and names the other.
    # VI: App giữ những gì đang hiện theo id mà nó đã hỏi, nên câu trả lời mang id đó và nêu id kia.
    for path, expected in ((old, (rows[1].id, room)), (f"/conversations/{room}", (room, None))):
        data = (await an.call("GET", path))["data"]
        assert (data["id"], data["mergedIntoId"]) == expected
    for path in ("/messages", "/files"):
        assert await an.call("GET", old + path) == await an.call("GET", f"/conversations/{room}{path}")
    found = (await an.call("GET", "/search", params={"workspaceId": ws, "q": "id cu", "conversationId": rows[1].id}))["data"]["messages"]
    assert [item["id"] for item in found] == [message["id"]]
    await an.call("PUT", old + "/mute", json={"muted": True})
    assert (await an.call("POST", old + "/read", json={"seq": 1}))["data"]["lastReadSeq"] == 1
    [listed] = [row for row in (await an.call("GET", "/conversations", params={"workspaceId": far}))["data"] if row["id"] == room]
    assert listed["muted"] and listed["unread"] == 0
    assert await open_in(an, ws, binh) == (room, False)
    # One's own messages are never unread, even after the mark. VI: Tin của chính mình không bao giờ là chưa đọc, kể cả nằm sau mốc.
    async with factory() as db:
        await db.execute(text("UPDATE chat_members SET last_read_seq=0 WHERE conversation_id=:id"), {"id": room})
        await db.commit()
    unread = [(await person.call("GET", f"/conversations/{room}"))["data"]["unread"] for person in (an, binh)]
    assert unread == [1, 0] and (await binh.call("GET", "/unread", params={"workspaceId": ws}))["data"]["messages"] == 0


@scenario
async def test_a_direct_chat_outlives_one_of_its_workspaces(factory, seed, admin, an, binh, chi, viewer, foreigner):
    ws, far = seed["workspace_id"], seed["foreign"]["workspace_id"]
    await membership(factory, far, an, binh, chi)

    async def open_in(person, workspace, other):
        return (await person.call("POST", "/conversations", json={"workspaceId": workspace, "userIds": [other.id]}))["data"]

    room = (await open_in(an, ws, binh))["id"]
    assert (await open_in(an, far, binh))["id"] == room
    one, here = f"/conversations/{room}", {"workspaceId": ws}
    team = (await group(an, ws, binh, chi))["id"]
    file = (await an.call("POST", one + "/files", files={"file": ("a.txt", b"a", "text/plain")}))["data"]
    message = await an.send(room, "Mật khẩu cũ", attachmentIds=[file["id"]])
    download = f"/api/v1/attachments/{file['id']}/download"

    async def state(person):
        data = (await person.call("GET", one))["data"]
        other = next(member for member in data["members"] if member["id"] != person.id)
        return data["workspaceId"], data["readOnly"], other["active"]

    async def reads(person):
        await person.call("GET", one + "/messages")
        assert (await person.call("GET", download)).content == b"a"

    async def only_reads(person):
        await reads(person)
        mine = message if person is an else None
        for method, path, extra in [
            ("POST", one + "/messages", {"json": {"content": "x"}}), ("POST", one + "/typing", {}), ("POST", one + "/files", {"files": {"file": ("b.txt", b"b", "text/plain")}}),
            ("POST", f"/messages/{message['id']}/reactions/toggle", {"json": {"emoji": "👍"}}), ("POST", f"/messages/{message['id']}/issues", {"json": {"issueId": "x"}}),
            *([("PATCH", f"/messages/{mine['id']}", {"json": {"content": "x"}})] if mine else []),
        ]:
            await person.call(method, path, 403, **extra)

    async def shut_out(person):
        for path in (one, one + "/messages", one + "/files", f"/messages/{message['id']}", download):
            await person.call("GET", path, 404)
        await person.call("POST", one + "/messages", 404, json={"content": "x"})

    async def strangers():
        # The owner of the other workspace, its administrator and a colleague in both never get in.
        # VI: Chủ của workspace kia, admin và đồng nghiệp ở cả hai nơi không bao giờ vào được.
        for person in (admin, viewer, foreigner, chi):
            await shut_out(person)

    await strangers()
    assert await state(an) == await state(binh) == (ws, False, True)

    # Binh leaves the workspace the chat is kept in: both go on through the other one, files and mentions too. The group is lost.
    # VI: Bình rời workspace chứa cuộc trò chuyện: cả hai nhắn tiếp qua workspace kia, kể cả tệp và nhắc tên. Nhóm thì mất.
    await membership(factory, ws, binh, status="SUSPENDED")
    assert await state(an) == await state(binh) == (far, False, True)
    await reads(binh)
    await binh.send(room, "Vẫn nhắn được")
    await an.send(room, "Nhắc Bình", mentionIds=[binh.id])
    notes = (await binh.call("GET", "/api/v1/notifications", params={"workspaceId": far, "unreadOnly": True}))["data"]
    assert [note["entityId"] for note in notes] == [room]
    await binh.call("GET", f"/conversations/{team}", 404)
    await binh.call("GET", "/conversations", 403, params=here)
    await strangers()

    # Each is left in a workspace the other is not in: both read, neither writes nor sees whether the other is online.
    # VI: Mỗi người còn ở một workspace mà người kia không ở: cả hai đọc được, không ai nhắn được hay biết người kia có online.
    await membership(factory, far, an, status="SUSPENDED")
    assert await state(an) == (ws, True, False) and await state(binh) == (far, True, False)
    await only_reads(an)
    await only_reads(binh)
    await strangers()

    # Gone from every workspace of it: nothing is left, in the list, the search and the live events either.
    # VI: Rời mọi workspace của nó: không còn gì, cả trong danh sách, tìm kiếm và sự kiện trực tiếp.
    await membership(factory, far, binh, status="SUSPENDED")
    await shut_out(binh)
    await only_reads(an)
    binh.take()
    # Taking back one's own words still works. VI: Vẫn thu hồi được lời của chính mình.
    last = (await an.call("GET", one + "/messages"))["data"][-1]
    await an.call("DELETE", f"/messages/{last['id']}")
    assert binh.take() == []

    # Opened again from a workspace both are in, it can be written in again.
    # VI: Mở lại từ một workspace có cả hai thì lại nhắn được.
    other = (await open_in(an, ws, chi))["id"]
    await an.send(other, "Chào Chi")
    await membership(factory, far, an)
    await membership(factory, ws, chi, status="SUSPENDED")
    assert (await an.call("GET", f"/conversations/{other}"))["data"]["readOnly"]
    await chi.call("GET", f"/conversations/{other}", 404)
    # What was written with someone who left is still found, and not by the one who left.
    # VI: Tin cũ với người đã rời vẫn tìm thấy, còn người đã rời thì không.
    words = {"workspaceId": far, "q": "chao chi"}
    assert [one["content"] for one in (await an.call("GET", "/search", params=words))["data"]["messages"]] == ["Chào Chi"]
    assert (await chi.call("GET", "/search", params=words))["data"]["messages"] == []
    again = await open_in(chi, far, an)
    assert (again["id"], again["readOnly"], again["workspaceId"]) == (other, False, far)
    await chi.send(other, "Chào Ân")


@scenario
async def test_deleting_a_workspace_keeps_direct_chats_of_another(factory, seed, admin, an, binh, chi, _viewer, _foreigner):
    ws, far = seed["workspace_id"], seed["foreign"]["workspace_id"]
    await membership(factory, far, an, binh)
    rooms = [(await an.call("POST", "/conversations", json={"workspaceId": place, "userIds": [other.id]}))["data"]["id"] for place, other in ((ws, binh), (far, binh), (ws, chi))]
    assert rooms[0] == rooms[1]
    files = [(await an.call("POST", f"/conversations/{rooms[0]}/files", files={"file": (name, b"a", "text/plain")}))["data"]["id"] for name in ("sent.txt", "waiting.txt")]
    await an.send(rooms[0], "Giữ lại", attachmentIds=files[:1])
    await an.send(rooms[2], "Mất theo")
    async with factory() as db:
        name = (await db.execute(text("SELECT name FROM workspaces WHERE id=:id"), {"id": ws})).scalar_one()
    await admin.call("DELETE", f"/api/v1/workspaces/{ws}", json={"confirmationName": name})
    [left] = (await binh.call("GET", "/conversations", params={"workspaceId": far}))["data"]
    assert (left["id"], left["workspaceId"], left["readOnly"], left["lastMessage"]["filename"]) == (rooms[0], far, False, "sent.txt")
    assert (await binh.call("GET", f"/api/v1/attachments/{files[0]}/download")).content == b"a"
    await an.send(rooms[0], "Tệp còn chờ", attachmentIds=files[1:])
    await an.call("GET", f"/conversations/{rooms[2]}", 404)


@scenario
async def test_cards_of_another_workspace_follow_its_members(factory, seed, _admin, an, binh, chi, _viewer, _foreigner):
    ws, far_seed = seed["workspace_id"], seed["foreign"]
    far = far_seed["workspace_id"]
    await membership(factory, far, an, team=far_seed["team_id"])
    await membership(factory, far, binh)
    near = await issue(factory, seed, title="Việc gần", team=False)
    same = await issue(factory, far_seed, title="Trùng mã", team=False)
    shared = await issue(factory, far_seed, title="Việc xa mật", team=False)
    team_only = await issue(factory, far_seed, title="Việc nhóm mật")
    assert near["identifier"] == same["identifier"]
    room = (await group(an, ws, binh, chi))["id"]
    message = await an.send(room, " ".join(item["identifier"] for item in (near, shared, team_only)))

    async def cards(person):
        listed = (await person.call("GET", f"/conversations/{room}/issues"))["data"]
        shown = (await person.call("GET", f"/messages/{message['id']}"))["data"]["issues"]
        assert {card["identifier"]: card.get("title") for card in listed} == {card["identifier"]: card.get("title") for card in shown}
        return {card["identifier"]: (card.get("title"), card.get("workspaceSlug")) for card in shown}

    here, there = near["identifier"], far_seed["slug"]
    # The conversation's own workspace wins when both use a code. VI: Hai nơi trùng mã thì lấy workspace của cuộc trò chuyện.
    full = {here: ("Việc gần", seed["slug"]), shared["identifier"]: ("Việc xa mật", there), team_only["identifier"]: ("Việc nhóm mật", there)}
    closed = (None, None)
    assert await cards(an) == full
    assert await cards(binh) == {**full, team_only["identifier"]: closed}
    assert await cards(chi) == {**full, shared["identifier"]: closed, team_only["identifier"]: closed}
    assert "mật" not in str(await chi.call("GET", "/search", params={"workspaceId": ws, "q": shared["identifier"]}))
    # Neither a code nor an id of a closed task gives a card. VI: Mã hay id của task không mở được đều không cho thẻ.
    note = await chi.send(room, shared["identifier"])
    assert note["issues"] == []
    await chi.call("POST", f"/messages/{note['id']}/issues", 404, json={"issueId": shared["id"]})
    assert (await binh.call("POST", f"/messages/{note['id']}/issues", json={"issueId": shared["id"]}))["data"]["issues"][0]["title"] == "Việc xa mật"
    # Out of the other workspace, its tasks close, those of a team too. VI: Ra khỏi workspace kia thì task ở đó đóng lại, cả task của nhóm.
    await membership(factory, far, an, status="SUSPENDED")
    assert await cards(an) == {**full, shared["identifier"]: closed, team_only["identifier"]: closed}
