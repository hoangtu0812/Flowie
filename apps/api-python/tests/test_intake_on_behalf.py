"""Requests sent for a colleague found in the company directory (DTD-2296). Microsoft Graph is faked.

VI: Yêu cầu gửi hộ đồng nghiệp tìm trong danh bạ công ty (DTD-2296). Microsoft Graph là bản giả.
"""

import uuid
from types import SimpleNamespace

import httpx
import pytest

from app.modules.identity.auth import _upsert_microsoft_user
from app.modules.intake import directory
from app.services.microsoft_identity import MicrosoftProfile
from tests.test_intake_notices import Mail
from tests.test_intake_portal import TENANT, join, needs_database, run, send
from tests.test_intake_triage import decide, new


def account(name, **changes):
    key = str(uuid.uuid4())
    return {"id": key, "displayName": name, "mail": f"{key}@example.test", "userPrincipalName": f"{key}@example.test", "accountEnabled": True, "userType": "Member", **changes}


class Graph:
    """The directory; `status` answers every read with an error. VI: Danh bạ giả; `status` khiến mọi lần đọc báo lỗi."""

    def __init__(self, monkeypatch, *people):
        self.people, self.status, self.asked = list(people), None, []
        monkeypatch.setattr(directory, "_tokens", {})
        real = httpx.AsyncClient
        monkeypatch.setattr(directory, "httpx", SimpleNamespace(AsyncClient=lambda **options: real(transport=httpx.MockTransport(self.answer), **options), HTTPError=httpx.HTTPError))

    def answer(self, request):
        if request.url.path.endswith("/token"):
            return httpx.Response(200, json={"access_token": "app-token", "expires_in": 3600})
        self.asked.append(request)
        assert request.headers["authorization"] == "Bearer app-token"
        if self.status:
            return httpx.Response(self.status, json={"error": {"message": "secret detail"}})
        if request.url.path.endswith("/users"):
            return httpx.Response(200, json={"value": self.people})
        found = [person for person in self.people if person["id"] == request.url.path.rsplit("/", 1)[1]]
        return httpx.Response(200, json=found[0]) if found else httpx.Response(404)


@needs_database
def test_only_active_colleagues_are_found_and_a_failure_is_explained(monkeypatch):
    bich = account("Bích")
    graph = Graph(monkeypatch, bich, account("Khách", userType="Guest"), account("Cũ", accountEnabled=False), account("Ngoài", userPrincipalName="x_gmail.com#EXT#@bsr.test"))

    async def scenario(world):
        portal = await world.portal()
        people = f"/api/v1/intake/portals/{portal['id']}/people"
        assert (await world.ann.get(people, params={"q": "bi"})).status_code == 404
        await join(world.ann, portal)
        found = await world.ann.get(people, params={"q": 'bi" OR "mail:x&\\'})
        assert found.json()["data"] == [{"id": bich["id"], "name": "Bích", "email": bich["mail"]}]
        assert "app-token" not in found.text
        assert graph.asked[-1].url.params["$search"].startswith('"displayName:bi OR mail:x" OR "mail:')
        assert (await world.ann.get(people, params={"q": "b"})).status_code == 400

        for status, words in ((403, "cannot search"), (500, "does not answer")):
            graph.status = status
            refused = await world.ann.get(people, params={"q": "bi"})
            assert refused.status_code == 503 and words in refused.json()["message"] and "secret" not in refused.text
        assert (await send(world.ann, portal)).status_code == 201
        assert (await send(world.ann, portal, onBehalfOf=bich["id"])).status_code == 503

    run(monkeypatch, scenario)


@needs_database
def test_both_people_follow_the_request_and_nobody_else_learns_their_names(monkeypatch):
    new_person = account("Bích Mới")
    graph = Graph(monkeypatch, new_person)

    async def scenario(world):
        portal, other = await world.portal(), await world.portal("Khác")
        await join(world.ann, portal)
        base = f"/api/v1/intake/portals/{portal['id']}"
        ben = account("Ben", mail=world.people["ben"]["email"], id=str(uuid.uuid4()))
        graph.people.append(ben)
        await world.sql("UPDATE user_identities SET provider_account_id=:account WHERE user_id=:id", account=f"{TENANT.lower()}:{ben['id']}", id=world.people["ben"]["id"])

        sent = await send(world.ann, portal, onBehalfOf=ben["id"])
        assert sent.status_code == 201, sent.text
        # Ben reads this portal and nothing more. VI: Ben đọc được cổng này và không gì khác.
        for client, author in ((world.ann, "ann"), (world.ben, "ben")):
            assert [row["number"] for row in (await client.get(f"{base}/mine")).json()["data"]] == [1], author
            assert (await client.get(f"{base}/mine/1")).json()["data"]["people"] == {"sender": "Ann", "onBehalfOf": "Ben"}
        assert (await world.ben.get(f"/api/v1/intake/portals/{other['id']}")).status_code == 404
        assert (await world.sql("SELECT count(*) FROM workspace_members WHERE user_id=:id", id=world.people["ben"]["id"]))[0][0] == 0

        # A third person sees the short line alone. VI: Người thứ ba chỉ thấy dòng rút gọn.
        await join(world.colleague, portal)
        listed = await world.colleague.get(f"{base}/items")
        assert listed.status_code == 200 and "Ann" not in listed.text and "Ben" not in listed.text
        assert (await world.colleague.get(f"{base}/mine/1")).status_code == 404

        ((submission,),) = await world.sql("SELECT id FROM intake_submissions WHERE portal_id=:id", id=portal["id"])
        team = (await world.member.get(world.manage(f"/submissions/{submission}"))).json()["data"]
        assert (team["submitter"]["name"], team["onBehalfOf"]["name"]) == ("Ann", "Ben")
        assert (await world.member.get(world.manage("/submissions"))).json()["data"][0]["onBehalfOf"]["name"] == "Ben"

        # Both get the question; who switched emails off does not. VI: Cả hai nhận câu hỏi; ai tắt email thì không.
        mail = Mail(world)

        async def ask():
            await world.member.post(world.manage(f"/submissions/{submission}/messages"), data={"kind": "question", "content": "Máy nào?"})
            return sorted(address for address, _ in await mail())

        assert await ask() == sorted([world.people["ann"]["email"], world.people["ben"]["email"]])
        await world.ben.patch(f"{base}/me", json={"emailEnabled": False})
        assert await ask() == [world.people["ann"]["email"]]

        assert (await world.ben.post(f"{base}/mine/1/messages", data={"content": "Máy A"})).status_code == 201
        reply = (await world.ann.get(f"{base}/mine/1")).json()["data"]["messages"]
        assert [(item["author"], item["mine"]) for item in reply] == [(None, False), (None, False), ("Ben", False)]

        await decide(world, submission, new(world, "Một"))
        ((reporter, text),) = await world.sql("SELECT reporter_id, description FROM issues WHERE id=(SELECT issue_id FROM intake_items WHERE portal_id=:id)", id=portal["id"])
        assert "Ann gửi hộ Ben" in text and reporter not in (world.people["ann"]["id"], world.people["ben"]["id"])

        # The person needing the work is the reporter once they belong to the workspace.
        # VI: Người cần hỗ trợ là reporter khi họ thuộc workspace.
        colleague = account("Colleague", mail=world.people["colleague"]["email"])
        graph.people.append(colleague)
        await world.sql("UPDATE user_identities SET provider_account_id=:account WHERE user_id=:id", account=f"{TENANT.lower()}:{colleague['id']}", id=world.people["colleague"]["id"])
        await send(world.ann, portal, onBehalfOf=colleague["id"])
        ((second,),) = await world.sql("SELECT id FROM intake_submissions WHERE portal_id=:id AND number=2", id=portal["id"])
        await decide(world, second, new(world, "Hai"))
        ((reporter,),) = await world.sql("SELECT i.reporter_id FROM issues i JOIN intake_items it ON it.issue_id=i.id JOIN intake_results r ON r.item_id=it.id WHERE r.submission_id=:id", id=second)
        assert reporter == world.people["colleague"]["id"]

        # Withdrawing is open to both. VI: Cả hai đều rút được.
        await send(world.ann, portal, onBehalfOf=ben["id"])
        assert (await world.ben.post(f"{base}/mine/3/withdraw")).status_code == 200

    run(monkeypatch, scenario)


@needs_database
def test_somebody_new_keeps_one_account_and_a_removed_person_cannot_be_chosen(monkeypatch):
    new_person, stranger = account("Bích Mới"), str(uuid.uuid4())
    Graph(monkeypatch, new_person)

    async def scenario(world):
        portal = await world.portal()
        await join(world.ann, portal)
        for refused in (stranger, "../me", "Bích Mới"):
            assert (await send(world.ann, portal, onBehalfOf=refused)).status_code == 400
        assert (await send(world.ann, portal, onBehalfOf=new_person["id"])).status_code == 201
        assert (await send(world.ann, portal, onBehalfOf=new_person["id"])).status_code == 201
        ((made, last_login),) = await world.sql("SELECT id, last_login_at FROM users WHERE email=:email", email=new_person["mail"])
        assert last_login is None

        # The first sign-in finds that account, and it is set up like any other new one.
        # VI: Lần đăng nhập đầu dùng đúng tài khoản đó, và nó được chuẩn bị như mọi tài khoản mới.
        profile = MicrosoftProfile(object_id=new_person["id"].upper(), tenant_id=TENANT, email=new_person["mail"], name="Bích Mới")
        for _ in range(2):
            async with world.factory() as db:
                assert await _upsert_microsoft_user(db, profile, timezone_name="UTC", settings=world.app.state.settings) == made
        assert (await world.sql("SELECT count(*) FROM workspace_members WHERE user_id=:id AND role='OWNER'", id=made))[0][0] == 1
        assert (await world.sql("SELECT count(*) FROM workspace_members WHERE user_id=:id AND workspace_id=:workspace", id=made, workspace=world.workspace))[0][0] == 0
        assert (await world.sql("SELECT count(*) FROM intake_submissions WHERE on_behalf_id=:id", id=made))[0][0] == 2

        await world.lead.patch(world.manage(f"/portals/{portal['id']}/participants/{made}"), json={"removed": True})
        assert (await world.ann.get(f"/api/v1/intake/portals/{portal['id']}/people", params={"q": "bí"})).json()["data"] == []
        assert (await send(world.ann, portal, onBehalfOf=new_person["id"])).status_code == 409
        assert (await world.sql("SELECT count(*) FROM intake_submissions WHERE portal_id=:id", id=portal["id"]))[0][0] == 2

    run(monkeypatch, scenario)


@pytest.mark.parametrize("row", [{"id": "x", "displayName": "An", "mail": "a@b.c"}])
def test_an_answer_without_the_account_state_is_not_trusted(row):
    with pytest.raises(directory.ApiError):
        directory._person(row)
