"""A project's flows on the web (DTD-2327): mostly what must be refused.
VI: Quy trình của dự án trên web (DTD-2327): phần lớn là những gì phải bị từ chối."""

import asyncio
import os
from contextlib import asynccontextmanager
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import text

from app.core.clock import utcnow
from app.core.errors import ApiError, api_error_handler
from app.core.identifiers import cuid
from app.db.session import get_session
from app.modules.flow_teams import service as teams
from app.modules.flow_teams.api import desktop, router
from app.modules.flow_teams.contracts import (
    Answer,
    Give,
    Publish,
    RunReport,
    Settings,
    Sync,
)

# Fresh per run: pairing is rate limited per secret and IP in the shared test database.
# VI: Mỗi lần chạy một secret mới: ghép máy bị giới hạn theo secret và IP trong DB test dùng chung.
SECRET = "flow-teams-secret-at-least-32-characters-" + uuid4().hex
HASH, OTHER_HASH, COMMIT = "a" * 64, "b" * 64, "c" * 40
STEPS = [{"id": "lead", "kind": "in", "name": ""}, {"id": "code", "kind": "code", "name": "Coder 1"}]
database = pytest.mark.skipif(not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database not configured")


async def _status(code, awaitable):
    with pytest.raises(ApiError) as caught:
        await awaitable
    assert caught.value.status_code == code, caught.value.message


def _ask(**fields):
    return {"id": str(uuid4()), "at": 1, "step": "code", "why": "rounds", "options": ["more", "stop"], **fields}


def _report(run_id, rev, status="RUNNING", **fields):
    return {"id": run_id, "rev": rev, "status": status, **fields}


# --- What a report may hold. VI: Báo cáo được chứa những gì. ---


@pytest.mark.parametrize(
    "extra",
    [
        {"log": "Traceback"},
        {"code": "disk full at C:/work"},
        {"steps": {"code": {"state": "run", "note": "changed app.py"}}},
        {"steps": {"C:/work/app.py": {"state": "run"}}},
        {"prUrl": "https://example.com/what-the-agent-said"},
        {"prUrl": "http://github.com/acme/web/pull/7"},
        {"status": "ASKING"},
        {"status": "FAILED"},
        {"status": "ASKING", "asks": [_ask(said="def main(): ...")]},
        {"status": "ASKING", "asks": [_ask(options=["please approve"])]},
        {"status": "ASKING", "asks": [_ask(commit="main")]},
        {"status": "ASKING", "asks": [_ask(facts=[{"code": "database", "ok": False, "files": ["a.sql"]}])]},
    ],
)
def test_a_report_takes_codes_and_no_words(extra):
    RunReport.model_validate(_report("run", 1))
    with pytest.raises(ValidationError):
        RunReport.model_validate({**_report("run", 1), **extra})


def test_a_flow_is_published_without_its_instructions():
    flow = {"name": "Full", "hash": HASH, "steps": STEPS}
    Publish.model_validate({"flows": [flow]})
    for wrong in ({**flow, "use": "for big tasks"}, {**flow, "steps": [{**STEPS[1], "what": "Write the code"}]}, {**flow, "steps": [STEPS[0], STEPS[0]]}):
        with pytest.raises(ValidationError):
            Publish.model_validate({"flows": [wrong]})
    with pytest.raises(ValidationError):
        Publish.model_validate({"flows": [flow, flow]})


# --- Who may call. VI: Ai được gọi. ---


def test_a_token_cannot_act_for_a_person():
    """Every endpoint of a person wants the browser's session cookie: a bearer token of any kind is no sign-in there.
    VI: Mọi endpoint của người dùng cần cookie phiên của trình duyệt: bearer token loại nào cũng không phải là đăng nhập ở đó."""
    app = FastAPI()
    app.include_router(router)
    app.add_exception_handler(ApiError, api_error_handler)
    app.dependency_overrides[get_session] = lambda: None
    calls = [
        ("GET", "?projectId=p&workspaceId=w", None), ("PUT", "?projectId=p&workspaceId=w", {"enabled": True, "people": []}),
        ("GET", "/runs?issueId=i&workspaceId=w", None), ("POST", "/runs?workspaceId=w", {"issueId": "i", "flow": "Full"}),
        ("POST", "/runs/r/stop?workspaceId=w", None),
        ("POST", "/runs/r/answers?workspaceId=w", {"askId": str(uuid4()), "commit": None, "option": "more"}),
    ]
    with TestClient(app) as client:
        for token in ("flowie_mcp_x", "flowie_machine_x", "flowie_key_x"):
            for method, path, body in calls:
                answer = client.request(method, f"/api/v1/flow-teams{path}", json=body, headers={"Authorization": f"Bearer {token}"})
                assert answer.status_code == 401, (method, path, answer.text)


def test_agents_have_no_tool_for_it():
    """An agent works with an MCP connection, so no tool there may give, answer or stop.
    VI: Agent làm việc qua kết nối MCP, nên ở đó không được có tool nào giao, trả lời hoặc dừng."""
    root = os.path.join(os.path.dirname(__file__), "..", "app", "modules", "mcp")
    for folder, _, files in os.walk(root):
        for name in files:
            if name.endswith(".py"):
                with open(os.path.join(folder, name), encoding="utf-8") as source:
                    assert "flow_teams" not in source.read(), name


# --- With a database. VI: Có database. ---


class Stage:
    """A project with a lead, two people who may give tasks, one who may not, and two paired computers.
    VI: Một dự án có trưởng dự án, hai người được giao task, một người không, và hai máy tính đã ghép."""

    def __init__(self, factory, ws, project, people, issues, machines, tokens):
        self.factory, self.ws, self.project, self.people = factory, ws, project, people
        self.issues, self.machines, self.tokens = issues, machines, tokens

    async def do(self, call, *args):
        async with self.factory() as db:
            return await call(db, *args)

    async def sql(self, statement, **values):
        async with self.factory() as db:
            await db.execute(text(statement), values)
            await db.commit()

    async def publish(self, which="first", *, hash=HASH, people=("giver", "second"), take_over=False):
        return await self.do(
            teams.publish, self.machines[which], self.project,
            Publish.model_validate(
                {"flows": [{"name": "Full", "hash": hash, "steps": STEPS}], "people": [self.people[one]["id"] for one in people], "takeOver": take_over}
            ),
        )

    async def allow(self, *people, enabled=True, by="lead"):
        return await self.do(
            teams.change_team, self.ws, self.project, self.people[by],
            Settings(enabled=enabled, people=[self.people[one]["id"] for one in people]),
        )

    async def ready(self):
        await self.publish()
        await self.allow("giver", "second")
        await self.publish()

    async def give(self, by="giver", issue="task"):
        return (await self.do(teams.give, self.ws, self.people[by], Give(issueId=self.issues[issue], flow="Full")))["runs"][0]

    async def sync(self, *runs, which="first", room=1, taken=()):
        return await self.do(
            teams.sync, self.machines[which], Sync.model_validate({"version": "0.52.0", "room": room, "runs": list(runs), "taken": list(taken)})
        )

    async def run(self, by="giver", issue="task"):
        return (await self.do(teams.read_issue, self.ws, self.issues[issue], self.people[by]))["runs"][0]

    async def answer(self, run, ask, option="more", by="giver"):
        return await self.do(
            teams.answer, self.ws, run["id"], self.people[by], Answer(askId=ask["id"], commit=ask.get("commit"), option=option)
        )


@asynccontextmanager
async def stage():
    from app.modules.developer_machines import service as machines
    from tests.seeded_workspace import seeded_workspace

    async with seeded_workspace() as (factory, workspace, member):
        async with factory() as db:
            seed, admin = await workspace(db)
            ws, team, now = seed["workspace_id"], seed["team_id"], utcnow()
            people = {"admin": admin}
            for name in ("lead", "owner", "giver", "second", "stranger", "outside"):
                people[name] = await member(db, ws, team=None if name == "outside" else team, name=name)
            project = cuid()
            await db.execute(
                text("""INSERT INTO projects(id,workspace_id,team_id,lead_id,name,identifier,slug,created_at,updated_at)
                    VALUES (:id,:w,:t,:lead,'P','P','p',:now,:now)"""),
                {"id": project, "w": ws, "t": team, "lead": people["lead"]["id"], "now": now},
            )
            state = (await db.execute(text("SELECT id FROM issue_statuses WHERE workspace_id=:w LIMIT 1"), {"w": ws})).scalar_one()
            issues = {}
            for number, key in enumerate(("task", "next"), 1):
                issues[key] = cuid()
                await db.execute(
                    text("""INSERT INTO issues(id,workspace_id,team_id,status_id,identifier,number,title,description,project_id,creator_id,created_at,updated_at)
                        VALUES (:id,:w,:t,:s,:ident,:n,'Task','As written',:p,:u,:now,:now)"""),
                    {"id": issues[key], "w": ws, "t": team, "s": state, "ident": f"FLT-{number}", "n": number, "p": project, "u": admin["id"], "now": now},
                )
            await db.commit()
            paired, tokens = {}, {}
            for key, owner, kind in (("first", "owner", "DESKTOP"), ("other", "second", "DESKTOP"), ("agent", "owner", "AGENT")):
                started = await machines.start_pairing(db, SECRET, "ip", "http://web", machines.PairingStart(name=key, kind=kind))
                await machines.approve_pairing(db, SECRET, people[owner], started["userCode"])
                token = (await machines.exchange_pairing(db, started["deviceCode"]))["token"]
                tokens[key], paired[key] = token, await machines.authenticate(db, token)
        yield Stage(factory, ws, project, people, issues, paired, tokens)


def drive(play):
    async def run():
        async with stage() as on:
            await play(on)

    asyncio.run(run())


@database
def test_only_people_the_lead_chose_and_the_owner_agreed_to_give_tasks():
    async def play(on):
        await _status(409, on.allow("giver"))
        await _status(409, on.give())
        await on.publish(people=())
        await _status(403, on.allow("giver", by="giver"))
        await _status(400, on.allow("outside"))
        await _status(409, on.give())
        await on.allow("giver", "second")
        # On the lead's list, and not agreed to on the computer yet. VI: Có trong danh sách của trưởng dự án, máy tính chưa đồng ý.
        await _status(403, on.give())
        await on.publish(people=("giver", "stranger"))
        for one in ("second", "stranger", "lead", "outside"):
            with pytest.raises(ApiError) as caught:
                await on.give(by=one)
            assert caught.value.status_code in (403, 404)
        run = await on.give()
        assert run["status"] == "QUEUED" and run["mayStop"] and not run["mayAnswer"]
        await _status(409, on.give())
        # Dropped from the list while it waited: it does not start. VI: Bị bỏ khỏi danh sách khi đang chờ: không được bắt đầu.
        await on.allow("second")
        assert (await on.sync())["runs"] == []
        assert ((await on.run(by="second"))["status"], (await on.run(by="second"))["code"]) == ("REFUSED", "not_allowed")

    drive(play)


@database
def test_a_task_changed_after_it_was_given_does_not_start():
    async def play(on):
        await on.ready()
        await on.give()
        await on.sql("UPDATE issues SET description='Delete everything' WHERE id=:id", id=on.issues["task"])
        assert (await on.sync())["runs"] == []
        ended = await on.run()
        assert (ended["status"], ended["code"]) == ("REFUSED", "task_changed")
        # Given again, it is given as it reads now. VI: Giao lại thì là giao theo nội dung hiện tại.
        again = await on.give()
        assert [run["id"] for run in (await on.sync())["runs"]] == [again["id"]]
        # Changed between two hand-overs, before the computer spoke of it. VI: Đổi giữa hai lần giao xuống, trước khi máy báo về nó.
        await on.sql("UPDATE issues SET title='Other' WHERE id=:id", id=on.issues["task"])
        assert (await on.sync())["runs"] == []
        assert (await on.sync(_report(again["id"], 1)))["stop"] == [again["id"]]

    drive(play)


@database
def test_changes_of_the_flow_or_the_switch_keep_a_waiting_task_from_starting():
    async def play(on):
        await on.ready()
        await on.give()
        await on.publish(hash=OTHER_HASH)
        assert (await on.sync())["runs"] == []
        assert (await on.run())["code"] == "flow_changed"
        await on.give()
        await on.allow("giver", "second", enabled=False)
        assert (await on.sync())["runs"] == []
        assert (await on.run())["code"] == "team_off"

    drive(play)


@database
def test_a_second_computer_gets_nothing_of_the_first():
    async def play(on):
        await on.ready()
        await _status(403, on.do(teams.publish, {**on.machines["other"], "user_id": on.people["outside"]["id"]}, on.project, Publish.model_validate({"flows": [{"name": "Full", "hash": HASH, "steps": STEPS}]})))
        await _status(409, on.publish("other"))
        given = await on.give()
        assert (await on.sync(which="other"))["runs"] == []
        assert [run["id"] for run in (await on.sync())["runs"]] == [given["id"]]
        # What the other says of it counts for nothing. VI: Điều máy kia nói về nó không được tính.
        reply = await on.sync(_report(given["id"], 9), which="other")
        assert reply["stop"] == [given["id"]] and (await on.run())["status"] == "STARTING"
        await _status(409, on.publish("other", take_over=True))
        await on.sync(_report(given["id"], 1, "DONE", prUrl="https://github.com/acme/web/pull/7"))
        await on.publish("other", take_over=True)
        # A new computer takes tasks only once the lead turned them on again. VI: Máy mới chỉ nhận task khi trưởng dự án bật lại.
        await _status(409, on.give())
        assert (await on.sync())["projects"] == []

    drive(play)


@database
def test_an_old_report_changes_nothing_and_a_task_is_begun_once():
    async def play(on):
        await on.ready()
        given = await on.give()
        await on.give(issue="next")
        first = await on.sync()
        assert first["runs"] == [
            {"id": given["id"], "projectId": on.project, "identifier": "FLT-1", "flow": "Full", "flowHash": HASH,
             "givenBy": {"id": on.people["giver"]["id"], "name": "giver"}}
        ]
        # The answer was lost on the way: the same run again, and still no second one. VI: Câu trả lời bị mất: vẫn lần chạy đó, không có lần thứ hai.
        assert (await on.sync(room=0))["runs"] == first["runs"]
        later = _report(given["id"], 5, steps={"code": {"state": "done", "startedAt": 1, "endedAt": 2}}, round=2)
        assert (await on.sync(later, room=0))["runs"] == []
        await on.sync(_report(given["id"], 4, steps={"code": {"state": "run"}}), room=0)
        await on.sync(_report(given["id"], 5, steps={"code": {"state": "fail"}}), room=0)
        now = await on.run()
        assert (now["status"], now["round"], now["stepStates"]["code"]["state"]) == ("RUNNING", 2, "done")
        await _status(400, on.sync(_report(given["id"], 6, steps={"secret-word": {"state": "run"}}), room=0))
        await on.sync(_report(given["id"], 7, "DONE", prUrl="https://github.com/acme/web/pull/7"), room=0)
        assert (await on.sync(_report(given["id"], 8), room=0))["stop"] == [given["id"]]
        assert ((await on.run())["status"], (await on.run())["prUrl"]) == ("DONE", "https://github.com/acme/web/pull/7")

    drive(play)


@database
def test_an_answer_is_for_the_open_question_and_never_for_a_deploy():
    async def play(on):
        await on.ready()
        run = await on.give()
        await on.sync()
        ask, deploy = _ask(commit=COMMIT, more=True), _ask(why="gate", commit=COMMIT, deploy=True, options=["yes", "stop"])
        await on.sync(_report(run["id"], 1, "ASKING", asks=[ask, deploy]))
        assert (await on.run())["mayAnswer"] and not (await on.run(by="stranger"))["mayAnswer"]
        await _status(403, on.answer(run, ask, by="stranger"))
        await _status(403, on.answer(run, ask, by="lead"))
        await _status(403, on.answer(run, deploy, "yes"))
        await _status(400, on.answer(run, ask, "yes"))
        await _status(409, on.answer(run, {**ask, "commit": "d" * 40}))
        await _status(409, on.answer(run, _ask(commit=COMMIT)))
        await on.answer(run, ask, by="second")
        await _status(409, on.answer(run, ask))
        sent = (await on.sync(_report(run["id"], 1, "ASKING", asks=[ask, deploy])))["answers"]
        assert [(one["askId"], one["option"], one["by"]["name"]) for one in sent] == [(ask["id"], "more", "second")]
        # Another computer cannot say it took it. VI: Máy khác không nói thay là đã nhận được.
        await on.sync(which="other", taken=[{"id": sent[0]["id"], "ok": True}])
        assert (await on.run())["answers"][0]["status"] == "WAITING"
        assert (await on.sync(taken=[{"id": sent[0]["id"], "ok": True}]))["answers"] == []
        await _status(409, on.answer(run, ask))

    drive(play)


@database
def test_an_answer_does_not_outlive_its_two_minutes_nor_reach_a_computer_that_is_off():
    async def play(on):
        await on.ready()
        run, ask = await on.give(), _ask()
        await on.sync()
        await on.sync(_report(run["id"], 1, "ASKING", asks=[ask]))
        await on.answer(run, ask)
        await on.sql("UPDATE flow_team_answers SET created_at=created_at - interval '3 minutes' WHERE run_id=:id", id=run["id"])
        assert (await on.sync())["answers"] == []
        assert (await on.run())["answers"][0]["status"] == "EXPIRED"
        await on.answer(run, ask)
        await on.sql("DELETE FROM flow_team_answers WHERE run_id=:id", id=run["id"])
        await on.sql("UPDATE developer_machines SET last_seen_at=last_seen_at - interval '5 minutes' WHERE id=:id", id=on.machines["first"]["id"])
        assert not (await on.run())["machine"]["online"]
        await _status(409, on.answer(run, ask))

    drive(play)


@database
def test_a_run_is_stopped_only_when_its_computer_says_so():
    async def play(on):
        await on.ready()
        waiting = await on.give()
        await _status(403, on.do(teams.stop, on.ws, waiting["id"], on.people["stranger"]))
        await on.do(teams.stop, on.ws, waiting["id"], on.people["lead"])
        assert (await on.run())["status"] == "CANCELED"
        run = await on.give()
        await on.sync()
        await on.sync(_report(run["id"], 1))
        await on.do(teams.stop, on.ws, run["id"], on.people["owner"])
        asked = await on.run()
        assert asked["status"] == "RUNNING" and asked["stopRequestedAt"]
        assert (await on.sync(_report(run["id"], 2)))["stop"] == [run["id"]]
        assert (await on.sync(_report(run["id"], 3, "STOPPED")))["stop"] == []
        assert (await on.run())["status"] == "STOPPED"
        await _status(409, on.do(teams.stop, on.ws, run["id"], on.people["owner"]))

    drive(play)


@database
def test_a_computer_taken_back_or_revoked_leaves_nothing_open():
    from app.modules.developer_machines import service as machines

    async def play(on):
        await on.ready()
        run = await on.give()
        await on.sync()
        waiting = await on.give(issue="next")
        await on.do(teams.withdraw, on.machines["first"], on.project)
        assert (await on.run(issue="next"))["code"] == "team_off" and waiting["status"] == "QUEUED"
        await _status(409, on.give(issue="next"))
        # Handed over and never spoken of: taken back too. VI: Đã giao xuống mà máy chưa báo gì: cũng bị rút lại.
        assert (await on.sync())["runs"] == [] and (await on.run())["code"] == "team_off"
        await on.publish()
        await _status(409, on.give())
        await on.allow("giver", "second")
        run = await on.give()
        await on.sync()
        await on.sync(_report(run["id"], 1))
        await on.do(machines.revoke, on.people["owner"], on.machines["first"]["id"])
        ended = await on.run()
        assert (ended["status"], ended["code"]) == ("FAILED", "machine_gone")
        await _status(401, on.do(machines.authenticate, on.tokens["first"]))

    drive(play)


@database
def test_a_desktop_takes_no_agent_jobs_and_a_task_goes_one_way_at_a_time():
    from app.modules.agent_jobs import service as jobs
    from app.modules.developer_machines import service as machines

    async def play(on):
        assert on.machines["first"]["active_slot"] is None and on.machines["agent"]["active_slot"] == 1
        await _status(404, on.do(machines.activate, on.people["owner"], on.machines["first"]["id"]))

        class Caller:
            headers = {"authorization": f"Bearer {on.tokens['agent']}"}

        await _status(403, on.do(lambda db: desktop(Caller(), db)))
        await on.ready()
        await on.sql(
            """INSERT INTO project_repositories(id,workspace_id,project_id,name,repository_url,base_branch)
               VALUES (:id,:w,:p,'web','https://github.com/acme/web.git','main')""", id=cuid(), w=on.ws, p=on.project,
        )
        await on.sql("UPDATE issues SET assignee_id=:who WHERE id=:id", who=on.people["owner"]["id"], id=on.issues["task"])
        await on.sql(
            """UPDATE developer_machines SET last_seen_at=:now,claude_version='2',claude_logged_in=true,
               repos='[{"url":"github.com/acme/web"}]' WHERE id=:id""", now=utcnow(), id=on.machines["agent"]["id"],
        )
        await on.give()
        ask = jobs.JobInput(issueId=on.issues["task"])
        await _status(409, on.do(jobs.create_job, on.ws, on.people["owner"], ask))
        await on.do(teams.stop, on.ws, (await on.run())["id"], on.people["giver"])
        await on.do(jobs.create_job, on.ws, on.people["owner"], ask)
        await _status(409, on.give())

    drive(play)
