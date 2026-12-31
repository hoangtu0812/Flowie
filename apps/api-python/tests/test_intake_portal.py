"""Request portals (DTD-1880): who gets in, what a post keeps, and what other people never see.

VI: Cổng nhận yêu cầu (DTD-1880): ai vào được, bài gửi giữ lại gì, và người khác không bao giờ thấy gì.
"""

import asyncio
import io
import os
import zipfile
from dataclasses import replace

import httpx
import pytest
from argon2 import PasswordHasher
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.clock import utcnow
from app.core.config import Settings, _async_database_url
from app.core.errors import ApiError
from app.core.identifiers import cuid
from app.db.session import get_session
from app.main import create_app
from app.modules.attachments import api as attachments
from app.modules.identity.auth import _upsert_microsoft_user, create_workspace_bootstrap
from app.modules.intake import files as intake_files
from app.modules.intake.files import (
    Upload,
    excerpt,
    file_type,
    place_images,
    safe_filename,
)
from app.services.microsoft_identity import MicrosoftProfile
from app.storage import minio
from tests.test_service_desk_asks import add_project

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32
PASSWORD = "Portal-test-password-2026"
ORIGIN = "http://localhost:3000"
TENANT = "33333333-3333-3333-3333-333333333333"
needs_database = pytest.mark.skipif(not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database not configured")


def office(part):
    body = io.BytesIO()
    with zipfile.ZipFile(body, "w") as book:
        book.writestr(part, "<x/>")
    return body.getvalue()


@pytest.mark.parametrize(
    "name,body,expected",
    [
        ("image.png", PNG, "image/png"),
        ("anything", b"\xff\xd8\xff\xe0", "image/jpeg"),
        ("a.avif", b"\0\0\0\x20ftypavif", "image/avif"),
        ("a.pdf", b"%PDF-1.7", "application/pdf"),
        ("a.docx", office("word/document.xml"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
        ("a.xlsx", office("xl/workbook.xml"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
        ("a.txt", "Ghi chú".encode(), "text/plain"),
        ("a.svg", b"<svg xmlns='http://www.w3.org/2000/svg'/>", None),
        ("a.png", b"<svg onload=alert(1)>", None),
        ("a.html", b"<script>", None),
        ("a.pdf", PNG, None),
        ("a.docx", office("xl/workbook.xml"), None),
        ("a.xlsx", b"PK\x03\x04 broken", None),
        ("a.txt", b"\0\1", None),
        ("a.exe", b"MZ", None),
    ],
)
def test_file_type_comes_from_the_bytes(name, body, expected):
    found = file_type(name, body)
    assert (found and found[0]) == expected


def test_pictures_keep_their_place_and_others_are_refused():
    one, two = (Upload(key, "a.png", "image/png", PNG, "k") for key in ("k1", "k2"))
    pdf = Upload("k3", "a.pdf", "application/pdf", b"%PDF-", "k")
    placed = place_images("A ![x](upload:k2) B\n![y](upload:k1) C", [one, two, pdf])
    assert placed == f"A ![x](/api/v1/attachments/{two.id}/preview) B\n![y](/api/v1/attachments/{one.id}/preview) C"
    for bad in ("![a](upload:gone)", "![a](https://elsewhere.test/x.png)", "![a]()", "![a](blob:http://x/1)", "![a](upload:k3)", '![a](<https://elsewhere.test/x.png> "t")'):
        with pytest.raises(ApiError):
            place_images(bad, [one, two, pdf])


def test_names_and_excerpts():
    assert safe_filename("Lỗi xuất Excel – đợt 2.PNG", "png") == "Loi_xuat_Excel_dot_2.png"
    assert safe_filename("....", "txt") == "file.txt"
    assert excerpt("Trước ![a](/api/v1/attachments/x/preview)\n\nsau") == "Trước sau"
    assert len(excerpt("a" * 500)) == 200


class Storage:
    """Object storage in memory; `fail` names a file whose upload is refused. VI: Kho object trong bộ nhớ."""

    objects: dict[str, bytes] = {}
    fail = ""

    def __init__(self, settings):
        pass

    async def put(self, key, body, content_type):
        if Storage.fail and Storage.fail in key:
            raise ApiError(502, "Could not store attachment.", "Bad Gateway")
        Storage.objects[key] = body

    async def get(self, key, **kwargs):
        return Storage.objects[key]

    async def delete(self, key):
        Storage.objects.pop(key, None)


class World:
    """One workspace with a receiving team, and signed-in clients. VI: Một workspace có team tiếp nhận, và các client đã đăng nhập."""

    async def start(self):
        self.engine = create_async_engine(_async_database_url(os.environ["MCP_TEST_DATABASE_URL"]))
        self.factory = async_sessionmaker(self.engine, expire_on_commit=False)
        plain = replace(Settings.from_environment(), auth_jwt_secret="portal-test-secret-at-least-32-characters", auth_cookie_secure=False, auth_login_ip_limit=10_000, app_url=ORIGIN,
                        azure_ad_tenant_id="", azure_ad_client_id="", azure_ad_client_secret="", azure_ad_redirect_uri="")
        self.app = create_app(plain)

        async def session():
            async with self.factory() as db:
                yield db

        self.app.dependency_overrides[get_session] = session
        self.app.state.session_factory = self.factory
        self.clients = []
        self.hash = PasswordHasher().hash(PASSWORD)
        async with self.factory() as db:
            owner = await self.user(db, "Owner")
            seed = await create_workspace_bootstrap(db, user_id=owner["id"], organization_name="Portal", workspace_name=cuid(), now=utcnow())
            self.workspace, self.team = seed["workspace_id"], seed["team_id"]
            self.project = await add_project(db, self.workspace, self.team, enabled=False)
            people = {"owner": owner}
            for key, role, team_role in (("lead", "MEMBER", "LEAD"), ("member", "MEMBER", "MEMBER"), ("guest", "MEMBER", "GUEST"), ("colleague", "MEMBER", None), ("viewer", "ADMIN_VIEWER", None)):
                people[key] = await self.user(db, key.title())
                await db.execute(
                    text("INSERT INTO workspace_members(id,workspace_id,user_id,status,role,created_at,updated_at) VALUES (:id,:workspace,:user,'ACTIVE',:role,:now,:now)"),
                    {"id": cuid(), "workspace": self.workspace, "user": people[key]["id"], "role": role, "now": utcnow()},
                )
                if team_role:
                    await db.execute(text('INSERT INTO team_members(team_id,user_id,role) VALUES (:team,:user,CAST(:role AS "TeamMemberRole"))'), {"team": self.team, "user": people[key]["id"], "role": team_role})
            for key in ("ann", "ben"):
                people[key] = await self.user(db, key.title())
            people["local"] = await self.user(db, "Local", microsoft=False)
            await db.commit()
        self.people = people
        for key, person in people.items():
            client = httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://testserver", headers={"origin": ORIGIN})
            signed = await client.post("/api/v1/auth/login", json={"email": person["email"], "password": PASSWORD})
            assert signed.status_code == 200, signed.text
            setattr(self, key, client)
            self.clients.append(client)
        # Password sign-in closes once Microsoft is set up, so it is switched on after everyone is in.
        # VI: Đăng nhập mật khẩu đóng khi có Microsoft, nên chỉ bật sau khi mọi người đã đăng nhập.
        self.plain = plain
        self.app.state.settings = replace(plain, azure_ad_tenant_id=TENANT, azure_ad_client_id="client", azure_ad_client_secret="secret", azure_ad_redirect_uri="https://poc.test/callback")
        return self

    async def user(self, db, name, microsoft=True):
        person = {"id": cuid(), "name": name}
        person["email"] = person["id"] + "@example.test"
        await db.execute(
            text("INSERT INTO users(id,name,email,password_hash,status,created_at,updated_at) VALUES (:id,:name,:email,:hash,'ACTIVE',:now,:now)"),
            {**person, "hash": self.hash, "now": utcnow()},
        )
        if microsoft:
            await db.execute(
                text("INSERT INTO user_identities(id,user_id,provider,provider_account_id,tenant_id,created_at,updated_at) VALUES (:id,:user,'MICROSOFT',:account,:tenant,:now,:now)"),
                {"id": cuid(), "user": person["id"], "account": f"{TENANT}:{person['id']}", "tenant": TENANT, "now": utcnow()},
            )
        return person

    async def portal(self, name="Khảo sát", client=None):
        made = await (client or self.lead).post(self.manage("/portals"), json={"teamId": self.team, "name": name, "projectIds": [self.project]})
        assert made.status_code == 201, made.text
        return made.json()["data"]

    def manage(self, path, workspace=None):
        return f"/api/v1/intake/manage{path}?workspaceId={workspace or self.workspace}"

    async def sql(self, statement, **values):
        async with self.factory() as db:
            result = await db.execute(text(statement), values)
            rows = result.all() if result.returns_rows else []
            await db.commit()
            return rows

    async def stop(self):
        for client in self.clients:
            await client.aclose()
        await self.engine.dispose()


def run(monkeypatch, scenario):
    monkeypatch.setattr(intake_files, "MinioStorage", Storage)
    monkeypatch.setattr(attachments, "MinioStorage", Storage)
    monkeypatch.setattr(minio, "MinioStorage", Storage)
    Storage.objects, Storage.fail = {}, ""

    async def go():
        world = await World().start()
        try:
            await scenario(world)
        finally:
            await world.stop()

    asyncio.run(go())


def post(content="Cần xuất Excel", files=(), key=None, department="Kế toán", **extra):
    """Arguments of one multipart post; `files` are (key, name, body). VI: Tham số của một lần gửi multipart."""
    parts = [("files", (name, body, "application/octet-stream")) for _, name, body in files]
    data = {"department": department, "content": content, "clientKey": key or cuid(), "fileKeys": [item[0] for item in files], **extra}
    return {"data": data, "files": parts or [("none", ("", b""))]}


async def join(client, portal):
    return await client.post("/api/v1/intake/join", json={"token": portal["sharePath"].rsplit("/", 1)[1]})


async def send(client, portal, **values):
    return await client.post(f"/api/v1/intake/portals/{portal['id']}/submissions", **post(**values))


@needs_database
def test_the_link_lets_people_in_and_the_team_can_take_it_back(monkeypatch):
    async def scenario(world):
        first, second = await world.portal("Cổng A"), await world.portal("Cổng B")
        base = f"/api/v1/intake/portals/{first['id']}"
        anonymous = httpx.AsyncClient(transport=httpx.ASGITransport(app=world.app), base_url="http://testserver", headers={"origin": ORIGIN})
        world.clients.append(anonymous)
        for path in ("/portals", f"/portals/{first['id']}", f"/portals/{first['id']}/items", f"/portals/{first['id']}/mine"):
            assert (await anonymous.get(f"/api/v1/intake{path}")).status_code == 401
        assert (await join(anonymous, first)).status_code == 401

        # Not joined, a wrong id and a wrong link look the same. VI: Chưa tham gia, sai id và sai link trông như nhau.
        unjoined, unknown = await world.ann.get(base), await world.ann.get("/api/v1/intake/portals/nothing")
        wrong = await world.ann.post("/api/v1/intake/join", json={"token": "wrong"})
        assert {(answer.status_code, answer.json()["message"]) for answer in (unjoined, unknown, wrong)} == {(404, "This request portal is not available.")}
        assert (await send(world.ann, first)).status_code == 404
        assert (await join(world.local, first)).status_code == 403

        for _ in range(2):
            joined = await join(world.ann, first)
            assert joined.json() == {"data": {"portalId": first["id"], "showIntro": False}}
        assert len(await world.sql("SELECT 1 FROM intake_participants WHERE portal_id=:id", id=first["id"])) == 1
        assert len(await world.sql("SELECT 1 FROM audit_logs WHERE entity_id=:id AND action='intake_portal.joined'", id=first["id"])) == 1
        assert [row["id"] for row in (await world.ann.get("/api/v1/intake/portals")).json()["data"]] == [first["id"]]
        assert (await world.ann.get(f"/api/v1/intake/portals/{second['id']}")).status_code == 404

        # Joining opens nothing else in Flowie. VI: Tham gia cổng không mở thêm gì trong Flowie.
        for path in (f"/api/v1/issues?workspaceId={world.workspace}", f"/api/v1/projects?workspaceId={world.workspace}", world.manage("/portals"), world.manage("/submissions")):
            assert (await world.ann.get(path)).status_code == 403, path
        assert (await world.ann.get("/api/v1/workspaces/me")).json()["data"] == []

        # The team and administrators need no link; another workspace member does.
        # VI: Team và quản trị không cần link; thành viên workspace khác thì cần.
        for insider in (world.owner, world.lead, world.member, world.guest, world.viewer):
            assert (await insider.get(base)).status_code == 200
        assert (await world.colleague.get(base)).status_code == 404

        # A new link ends the old one and keeps who is in. VI: Link mới kết thúc link cũ và giữ người đã vào.
        renewed = (await world.lead.post(world.manage(f"/portals/{first['id']}/rotate-link"))).json()["data"]
        assert renewed["sharePath"] != first["sharePath"]
        assert (await join(world.ben, first)).status_code == 404
        assert (await world.ann.get(base)).status_code == 200
        assert (await join(world.ben, renewed)).status_code == 200

        person = world.manage(f"/portals/{first['id']}/participants/{world.people['ben']['id']}")
        assert (await world.lead.patch(person, json={"removed": True})).status_code == 200
        assert (await world.ben.get(base)).status_code == 404
        assert (await join(world.ben, renewed)).status_code == 404
        assert (await world.lead.patch(person, json={"removed": False})).status_code == 200
        assert (await world.ben.get(base)).status_code == 200

        async def status(value):
            assert (await world.lead.patch(world.manage(f"/portals/{first['id']}"), json={"status": value})).status_code == 200

        sent = (await send(world.ann, first)).json()["data"]["number"]
        await status("paused")
        assert (await world.ann.get(base)).json()["data"]["accepting"] is False
        assert (await send(world.ann, first)).status_code == 409
        assert (await world.ann.post(f"{base}/mine/{sent}/messages", **post("Thêm ý"))).status_code == 201
        await status("closed")
        for path in ("", "/items", "/mine", f"/mine/{sent}"):
            assert (await world.ann.get(base + path)).status_code == 404
        assert (await join(world.ann, renewed)).status_code == 404
        assert (await world.member.get(world.manage("/submissions"))).json()["meta"]["total"] == 1
        await status("open")
        assert (await world.ann.get(base)).status_code == 200
        assert (await world.lead.patch(world.manage(f"/portals/{first['id']}"), json={"archived": True})).json()["data"]["archived"] is True
        assert (await world.ann.get(base)).status_code == 404
        assert [row["id"] for row in (await world.lead.get(world.manage("/portals"))).json()["data"]] == [second["id"]]

    run(monkeypatch, scenario)


@needs_database
def test_a_post_keeps_its_text_and_pictures_and_only_its_sender_and_the_team_read_it(monkeypatch):
    async def scenario(world):
        portal = await world.portal()
        base = f"/api/v1/intake/portals/{portal['id']}"
        await join(world.ann, portal)
        await join(world.ben, portal)
        pictures = [(f"p{index}", f"Ảnh {index}.png", PNG + bytes([index])) for index in range(5)]
        content = "\n\n".join(f"Đoạn {index}\n\n![Ảnh {index}](upload:p{index})" for index in range(5)) + "\n\nHết"
        # Files arrive in another order than the text names them. VI: Tệp tới theo thứ tự khác với chữ.
        sent = await send(world.ann, portal, content=content, files=[*reversed(pictures), ("d1", "Mẫu.pdf", b"%PDF-1.7")], submitterId=world.people["ben"]["id"], email="fake@example.test")
        assert sent.status_code == 201, sent.text
        assert sent.json() == {"data": {"number": 1}}
        mine = (await world.ann.get(f"{base}/mine/1")).json()["data"]
        assert set(mine) == {"number", "department", "content", "status", "createdAt", "revision", "canEdit", "canWithdraw", "people", "parts", "files", "messages"}
        assert mine["status"] == "pending"
        ids = [part.split("/preview")[0] for part in mine["content"].split("/api/v1/attachments/")[1:]]
        assert len(ids) == 5
        for index, file_id in enumerate(ids):
            assert f"Đoạn {index}\n\n![Ảnh {index}](/api/v1/attachments/{file_id}/preview)" in mine["content"]
            shown = await world.ann.get(f"/api/v1/attachments/{file_id}/preview")
            assert shown.content == PNG + bytes([index])
            assert shown.headers["content-type"] == "image/png"
        (paper,) = [item for item in mine["files"] if item["mimeType"] == "application/pdf"]
        assert paper["filename"] == "Mau.pdf"
        assert (await world.ann.get(f"/api/v1/attachments/{paper['id']}/preview")).status_code == 415
        saved = await world.ann.get(f"/api/v1/attachments/{paper['id']}/download")
        assert saved.headers["x-content-type-options"] == "nosniff" and saved.headers["content-disposition"].startswith("attachment")

        # Someone else in the portal: a short row, no name, no text, no file.
        # VI: Người khác trong cổng: một dòng rút gọn, không tên, không nội dung, không tệp.
        rows = (await world.ben.get(f"{base}/items")).json()["data"]
        assert [set(row) for row in rows["pending"]] == [{"number", "department", "status", "createdAt", "mine"}]
        assert rows["pending"][0]["mine"] is False
        assert (await world.ben.get(f"{base}/mine/1")).status_code == 404
        assert (await world.ben.post(f"{base}/mine/1/messages", **post("Chen vào"))).status_code == 404
        assert (await world.ben.post(f"{base}/mine/1/withdraw")).status_code == 404
        for path in ("preview", "download"):
            assert (await world.ben.get(f"/api/v1/attachments/{ids[0]}/{path}")).status_code == 404
            assert (await world.colleague.get(f"/api/v1/attachments/{ids[0]}/{path}")).status_code == 404
            assert (await world.guest.get(f"/api/v1/attachments/{ids[0]}/{path}")).status_code == 200
        # Metadata, listing, upload and delete stay shut. VI: Metadata, liệt kê, tải lên và xoá vẫn đóng.
        assert (await world.ann.get(f"/api/v1/attachments/{ids[0]}")).status_code == 404
        assert (await world.ann.delete(f"/api/v1/attachments/{ids[0]}")).status_code == 403
        assert (await world.owner.delete(f"/api/v1/attachments/{ids[0]}")).status_code == 403
        listing = await world.lead.get("/api/v1/attachments", params={"workspaceId": world.workspace, "entityType": "intake-submission", "entityId": "x"})
        assert listing.status_code in (400, 422)

        (row,) = (await world.guest.get(world.manage("/submissions"))).json()["data"]
        assert (row["submitter"]["name"], row["submitter"]["email"], row["department"]) == ("Ann", world.people["ann"]["email"], "Kế toán")
        assert row["excerpt"].startswith("Đoạn 0 Đoạn 1")
        whole = (await world.member.get(world.manage(f"/submissions/{row['id']}"))).json()["data"]
        assert whole["content"] == mine["content"]
        assert (await world.colleague.get(world.manage(f"/submissions/{row['id']}"))).status_code == 404

        # The closed portal shuts its files too, but not for the team. VI: Cổng đóng thì tệp cũng đóng, trừ với team.
        await world.lead.patch(world.manage(f"/portals/{portal['id']}"), json={"status": "closed"})
        assert (await world.ann.get(f"/api/v1/attachments/{ids[0]}/preview")).status_code == 404
        assert (await world.member.get(f"/api/v1/attachments/{ids[0]}/preview")).status_code == 200

    run(monkeypatch, scenario)


@needs_database
def test_a_post_is_stored_once_or_not_at_all(monkeypatch):
    async def scenario(world):
        portal = await world.portal()
        await join(world.ann, portal)
        picture = ("p", "a.png", PNG)
        answers = await asyncio.gather(*(send(world.ann, portal, content="![a](upload:p)", files=[picture], key="same-key") for _ in range(4)))
        assert {(answer.status_code, answer.json()["data"]["number"]) for answer in answers} == {(201, 1)}, [answer.text for answer in answers]
        assert (await send(world.ann, portal, key="same-key")).json()["data"]["number"] == 1
        assert len(Storage.objects) == 1
        assert await world.sql("SELECT count(*) FROM attachments WHERE entity_type='intake-submission' AND workspace_id=:id", id=world.workspace) == [(1,)]

        refused = {
            "no file for a picture": post("![a](upload:gone)"),
            "outside picture": post("![a](https://elsewhere.test/a.png)"),
            "svg": post(files=[("k", "a.svg", b"<svg/>")]),
            "renamed": post(files=[("k", "a.png", b"<html>")]),
            "over 10 MB": post(files=[("k", "a.txt", b"a" * (10 * 1024 * 1024 + 1))]),
            "empty": post("  "),
            "too long": post("a" * 20_001),
            "too many": post(files=[(f"k{index}", "a.png", PNG) for index in range(21)]),
            "a department too long": post(department="x" * 121),
            "bad key": post(key="không"),
            "one key for two": post(files=[("k", "a.png", PNG), ("k", "b.png", PNG)]),
        }
        for why, body in refused.items():
            answer = await world.ann.post(f"/api/v1/intake/portals/{portal['id']}/submissions", **body)
            assert answer.status_code == 400 and answer.json()["message"], (why, answer.text)

        # A storage failure leaves neither a row nor a file, and the number is not used up.
        # VI: Kho lưu lỗi thì không để lại dòng hay tệp nào, và số không bị mất.
        Storage.fail = "bad.png"
        broken = await send(world.ann, portal, files=[picture, ("q", "bad.png", PNG)], key="retry-key")
        assert broken.status_code == 502
        assert len(Storage.objects) == 1
        Storage.fail = ""
        assert (await send(world.ann, portal, files=[picture, ("q", "bad.png", PNG)], key="retry-key")).json()["data"]["number"] == 2

        # A database failure after the files are stored takes them away again.
        # VI: Database lỗi sau khi đã lưu tệp thì tệp được xoá lại.
        async def broken_files(*args):
            raise RuntimeError("database")

        kept = len(Storage.objects)
        with monkeypatch.context() as patch:
            patch.setattr("app.modules.intake.api.record_files", broken_files)
            assert (await send(world.ann, portal, files=[picture])).status_code == 500
        assert len(Storage.objects) == kept
        assert (await send(world.ann, portal)).json()["data"]["number"] == 3

        # Written from another site's page, or by someone who sends too much. VI: Gửi từ trang khác, hoặc gửi quá nhiều.
        assert (await world.ann.post("/api/v1/intake/join", json={"token": "x"}, headers={"origin": "https://elsewhere.test"})).status_code == 403
        await join(world.ben, portal)
        codes = [(await send(world.ben, portal)).status_code for _ in range(21)]
        assert codes == [201] * 20 + [429]

    run(monkeypatch, scenario)


@needs_database
def test_the_sender_adds_to_a_request_withdraws_it_and_the_team_hears_of_it(monkeypatch):
    async def scenario(world):
        portal = await world.portal()
        base = f"/api/v1/intake/portals/{portal['id']}"
        await join(world.ann, portal)
        for _ in range(2):
            await send(world.ann, portal)

        async def inbox(client):
            rows = (await client.get(f"/api/v1/notifications?workspaceId={world.workspace}")).json()["data"]
            return [(row["type"], row["data"]["message"], row["data"]["entityPath"]) for row in rows if row["entityType"] == "intake"]

        # Two posts within a minute are one notice, for the team only. VI: Hai bài trong một phút là một thông báo, chỉ cho team.
        assert await inbox(world.member) == [("intake.submitted", "sent a request", f"/intake?portal={portal['id']}")]
        assert await inbox(world.colleague) == []

        answered = await world.ann.post(f"{base}/mine/1/messages", **post("Thêm ảnh ![a](upload:p)", files=[("p", "a.png", PNG), ("t", "log.txt", b"loi")]))
        assert answered.status_code == 201, answered.text
        (message,) = answered.json()["data"]["messages"]
        assert (message["kind"], message["mine"], [item["filename"] for item in message["files"]]) == ("reply", True, ["a.png", "log.txt"])
        assert answered.json()["data"]["files"] == []
        assert (await inbox(world.member))[0][:2] == ("intake.replied", "replied on a request")

        # A question answered goes back in line; one being looked at stays there.
        # VI: Câu hỏi đã trả lời thì về hàng chờ; bài đang xem thì giữ nguyên.
        for state, after in (("waiting", "pending"), ("reviewing", "reviewing")):
            await world.sql("UPDATE intake_submissions SET state=:state, waiting_since=now() WHERE portal_id=:id AND number=1", state=state, id=portal["id"])
            assert (await world.ann.post(f"{base}/mine/1/messages", **post("Trả lời"))).json()["data"]["status"] == after
        assert await world.sql("SELECT waiting_since FROM intake_submissions WHERE portal_id=:id AND number=1", id=portal["id"]) == [(None,)]

        gone = (await world.ann.post(f"{base}/mine/2/withdraw")).json()["data"]
        assert (gone["status"], gone["canWithdraw"], gone["messages"][-1]["event"]) == ("withdrawn", False, "withdrawn")
        assert (await world.ann.post(f"{base}/mine/2/withdraw")).status_code == 409
        assert [row["number"] for row in (await world.ben_after_join(portal)).json()["data"]["pending"]] == [1]
        back = (await world.ann.post(f"{base}/mine/2/messages", **post("Vẫn cần"))).json()["data"]
        assert (back["status"], [item["event"] for item in back["messages"]]) == ("pending", ["withdrawn", None, "reopened"])

    async def ben_after_join(world, portal):
        await join(world.ben, portal)
        return await world.ben.get(f"/api/v1/intake/portals/{portal['id']}/items")

    monkeypatch.setattr(World, "ben_after_join", ben_after_join, raising=False)
    run(monkeypatch, scenario)


@needs_database
def test_only_leads_and_administrators_run_a_portal(monkeypatch):
    async def scenario(world):
        portal = await world.portal()
        body = {"teamId": world.team, "name": "Khác", "projectIds": [world.project]}
        for client in (world.member, world.guest, world.colleague, world.viewer, world.ann):
            assert (await client.post(world.manage("/portals"), json=body)).status_code == 403
            for call in (client.patch(world.manage(f"/portals/{portal['id']}"), json={"name": "Đổi tên"}), client.post(world.manage(f"/portals/{portal['id']}/rotate-link")),
                         client.get(world.manage(f"/portals/{portal['id']}/participants"))):
                assert (await call).status_code in (403, 404)
        listed = (await world.member.get(world.manage("/portals"))).json()
        assert [row["canManage"] for row in listed["data"]] == [False] and listed["meta"]["teams"] == []
        assert (await world.viewer.get(world.manage("/submissions"))).status_code == 200
        # A read-only administrator still sends a request as a person. VI: Quản trị chỉ đọc vẫn gửi yêu cầu với tư cách cá nhân.
        assert (await send(world.viewer, portal)).status_code == 201
        # Naming another workspace does not go around the check. VI: Khai workspace khác không qua mặt được kiểm tra.
        assert (await world.viewer.patch(world.manage(f"/portals/{portal['id']}", workspace="other"), json={"name": "Đổi tên"})).status_code in (403, 404)

        assert (await world.owner.post(world.manage("/portals"), json={**body, "projectIds": ["unknown"]})).status_code == 400
        changed = await world.owner.patch(world.manage(f"/portals/{portal['id']}"), json={"name": "Tên mới"})
        assert (changed.json()["data"]["name"], changed.json()["data"]["sharePath"]) == ("Tên mới", portal["sharePath"])
        world.app.state.settings = world.plain
        assert (await world.owner.post(world.manage("/portals"), json=body)).status_code == 409

    run(monkeypatch, scenario)


@needs_database
def test_the_department_is_optional_and_a_portal_may_fill_it_in(monkeypatch):
    async def scenario(world):
        portal = await world.portal()
        base, manage = f"/api/v1/intake/portals/{portal['id']}", world.manage(f"/portals/{portal['id']}")
        await join(world.ann, portal)

        async def filled():
            return (await world.ann.get(base)).json()["data"]["department"]

        async def change(value):
            return (await world.lead.patch(manage, json={"defaultDepartment": value})).json()["data"]["defaultDepartment"]

        assert await filled() is None
        await world.ann.post(f"{base}/submissions", **post(department="Nhân sự"))
        assert await filled() == "Nhân sự"
        assert await change("  KTTB ") == "KTTB" and await filled() == "KTTB"
        # Another change leaves it alone. VI: Thay đổi khác không đụng tới nó.
        assert (await world.lead.patch(manage, json={"name": "Tên mới"})).json()["data"]["defaultDepartment"] == "KTTB"
        cleared = await world.ann.post(f"{base}/submissions", **post(department=" "))
        assert cleared.status_code == 201, cleared.text
        assert await change("") is None and await filled() is None
        mine = (await world.ann.get(f"{base}/mine")).json()["data"]
        details = [(await world.ann.get(f"{base}/mine/{row['number']}")).json()["data"]["department"] for row in mine]
        assert len(details) == 2 and set(details) == {None, "Nhân sự"}
        assert (await world.lead.patch(manage, json={"defaultDepartment": "x" * 121})).status_code == 400

    run(monkeypatch, scenario)


@needs_database
def test_a_description_keeps_its_files_for_people_of_the_portal_only(monkeypatch):
    async def scenario(world):
        portal = await world.portal()
        base = f"/api/v1/intake/portals/{portal['id']}"
        intro = world.manage(f"/portals/{portal['id']}/intro")
        # No description: nothing to show first. VI: Chưa có mô tả: không có gì để hiện trước.
        assert (await join(world.ben, portal)).json()["data"]["showIntro"] is False
        await world.sql("UPDATE intake_portals SET intro=E'# Dòng 1\n* Dòng 2' WHERE id=:id", id=portal["id"])
        assert (await join(world.ann, portal)).json()["data"]["showIntro"] is True
        assert (await join(world.ann, portal)).json()["data"]["showIntro"] is False
        assert (await world.ann.get(f"{base}/intro")).json()["data"] == {"content": "# Dòng 1\n* Dòng 2", "format": "text", "files": []}

        for client in (world.member, world.viewer, world.ann):
            assert (await client.put(intro, **post("x"))).status_code in (403, 404)
        saved = await world.lead.put(intro, **post("# Mục\r\n![a](upload:k1)", files=[("k1", "a.png", PNG), ("k2", "b.pdf", b"%PDF-1.7")]))
        assert saved.status_code == 200, saved.text
        data = saved.json()["data"]
        picture, document = data["files"]
        link = f"/api/v1/attachments/{picture['id']}/preview"
        assert (data["format"], data["content"]) == ("markdown", f"# Mục\n![a]({link})")
        assert (await world.ann.get(f"{base}/intro")).json()["data"] == data
        assert (await world.ann.get(link)).content == PNG
        assert (await world.colleague.get(link)).status_code == 404
        assert (await world.lead.delete(f"/api/v1/attachments/{picture['id']}")).status_code == 403

        # Someone else's file cannot be borrowed, and a text too long changes nothing.
        # VI: Không mượn được tệp của nơi khác, và chữ quá dài thì không đổi gì.
        assert (await world.lead.put(intro, **post("![a](/api/v1/attachments/other/preview)"))).status_code == 400
        assert (await world.lead.put(intro, **post("ộ" * 300_001))).status_code == 400
        assert (await world.lead.get(intro)).json()["data"] == data
        longest = await world.lead.put(intro, **post("ộ" * (300_000 - len(f"![a]({link})")) + f"![a]({link})"))
        assert longest.status_code == 200 and len(longest.json()["data"]["content"]) == 300_000
        # The file left out is gone for good, the picture the text still shows is not.
        # VI: Tệp bị bỏ ra đã mất hẳn, ảnh còn hiện trong chữ thì không.
        assert (await world.ann.get(f"/api/v1/attachments/{document['id']}/download")).status_code == 404
        assert list(Storage.objects.values()) == [PNG]

        await world.sql("UPDATE intake_participants SET removed_at=now() WHERE portal_id=:id AND user_id=:user", id=portal["id"], user=world.people["ben"]["id"])
        assert (await world.ben.get(link)).status_code == 404 and (await world.ben.get(f"{base}/intro")).status_code == 404
        await world.lead.patch(world.manage(f"/portals/{portal['id']}"), json={"status": "closed"})
        assert (await world.ann.get(link)).status_code == 404 and (await world.lead.get(link)).status_code == 200
        emptied = await world.lead.put(intro, **post(""))
        assert emptied.json()["data"]["content"] == "" and Storage.objects == {}
        await world.lead.patch(world.manage(f"/portals/{portal['id']}"), json={"status": "open"})
        assert (await world.ann.get(base)).json()["data"]["hasIntro"] is False

    run(monkeypatch, scenario)


@needs_database
def test_the_database_keeps_one_public_item_per_issue_and_a_reason_for_every_closing(monkeypatch):
    async def scenario(world):
        portal = await world.portal()
        await join(world.ann, portal)
        await send(world.ann, portal)
        created = await world.owner.post("/api/v1/issues", json={"workspaceId": world.workspace, "teamId": world.team, "title": "Xuất Excel"})
        issue = created.json()["data"]["id"]
        ((submission,),) = await world.sql("SELECT id FROM intake_submissions WHERE portal_id=:id", id=portal["id"])
        item = "INSERT INTO intake_items(id,portal_id,number,issue_id,title,body) VALUES (:id,:portal,:number,:issue,'t','b')"
        await world.sql(item, id="item-" + submission, portal=portal["id"], number=1, issue=issue)
        with pytest.raises(IntegrityError):
            await world.sql(item, id=cuid(), portal=portal["id"], number=2, issue=issue)
        result = "INSERT INTO intake_results(id,submission_id,position,part,outcome,item_id,explanation) VALUES (:id,:submission,:position,'p',:outcome,:item,:why)"
        for outcome, item_id, why in (("created", None, "x"), ("invalid", None, None), ("invalid", None, "  "), ("other", None, "x")):
            with pytest.raises(IntegrityError):
                await world.sql(result, id=cuid(), submission=submission, position=1, outcome=outcome, item=item_id, why=why)
        await world.sql(result, id=cuid(), submission=submission, position=1, outcome="created", item="item-" + submission, why=None)
        # With work on it, a request can no longer be withdrawn. VI: Đã có việc thì không rút được nữa.
        assert (await world.ann.post(f"/api/v1/intake/portals/{portal['id']}/mine/1/withdraw")).status_code == 409

    run(monkeypatch, scenario)


@needs_database
def test_first_sign_in_from_a_portal_link_makes_no_personal_workspace():
    async def verify():
        engine = create_async_engine(_async_database_url(os.environ["MCP_TEST_DATABASE_URL"]))
        factory = async_sessionmaker(engine, expire_on_commit=False)
        settings = replace(Settings.from_environment(), admin_email="nobody@example.test")
        try:
            for next_path, expected in (("/intake/join/token", 0), ("/intakes", 1), (None, 1)):
                unique = cuid()
                async with factory() as db:
                    user = await _upsert_microsoft_user(db, MicrosoftProfile(object_id=unique, tenant_id=unique, email=f"{unique}@example.test", name="New"), timezone_name="UTC", settings=settings, next_path=next_path)
                async with factory() as db:
                    assert (await db.execute(text("SELECT count(*) FROM workspace_members WHERE user_id=:id"), {"id": user})).scalar_one() == expected, next_path
        finally:
            await engine.dispose()

    asyncio.run(verify())
