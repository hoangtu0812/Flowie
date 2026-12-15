import asyncio
import os
from uuid import uuid4

import pytest
from sqlalchemy import text

from app.core.clock import utcnow
from app.core.errors import ApiError
from app.core.identifiers import cuid

# Fresh per run: pairing is rate limited per secret and IP in the shared test database.
# VI: Mỗi lần chạy một secret mới: ghép máy bị giới hạn theo secret và IP trong DB test dùng chung.
SECRET = "agent-jobs-secret-at-least-32-characters-" + uuid4().hex


async def _status(code, awaitable):
    with pytest.raises(ApiError) as caught:
        await awaitable
    assert caught.value.status_code == code


@pytest.mark.skipif(not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database not configured")
def test_readiness_queue_lease_and_cancel():
    from app.modules.agent_jobs import service as jobs
    from app.modules.developer_machines import service as machines
    from app.modules.developer_machines.connection import _heartbeat
    from tests.seeded_workspace import seeded_workspace

    async def run():
        async with seeded_workspace() as (factory, workspace, member):
            async with factory() as db:
                seed, owner = await workspace(db)
                ws, team = seed["workspace_id"], seed["team_id"]
                dev = await member(db, ws, team=team, name="Dev")
                other = await member(db, ws, team=team, name="Other")
                await db.commit()
                now = utcnow()
                project, repo = cuid(), cuid()
                await db.execute(text("INSERT INTO projects(id,workspace_id,team_id,name,identifier,created_at,updated_at) VALUES (:id,:w,:t,'P','P',:now,:now)"),
                                 {"id": project, "w": ws, "t": team, "now": now})
                await db.execute(text("""INSERT INTO project_repositories(id,workspace_id,project_id,name,repository_url,base_branch)
                    VALUES (:id,:w,:p,'web','https://github.com/acme/web.git','main')"""), {"id": repo, "w": ws, "p": project})
                state = (await db.execute(text("SELECT id FROM issue_statuses WHERE workspace_id=:w LIMIT 1"), {"w": ws})).scalar_one()
                issues = {}
                for number, (key, pid, assignee) in enumerate(
                    (("task", project, dev["id"]), ("unassigned", project, None), ("loose", None, dev["id"])), 1
                ):
                    issues[key] = cuid()
                    await db.execute(text("""INSERT INTO issues(id,workspace_id,team_id,status_id,identifier,number,title,project_id,assignee_id,creator_id,created_at,updated_at)
                        VALUES (:id,:w,:t,:s,:ident,:n,'Task',:p,:a,:u,:now,:now)"""),
                                     {"id": issues[key], "w": ws, "t": team, "s": state, "ident": f"AIJ-{number}", "n": number,
                                      "p": pid, "a": assignee, "u": owner["id"], "now": now})
                await db.commit()

                async def check(issue="task"):
                    return (await jobs.readiness(db, ws, issues[issue], owner))["state"]

                async def pair(name):
                    started = await machines.start_pairing(db, SECRET, "ip", "http://web", machines.PairingStart(name=name))
                    await machines.approve_pairing(db, SECRET, dev, started["userCode"])
                    return await machines.exchange_pairing(db, started["deviceCode"])

                assert (await check("unassigned"), await check("loose"), await check()) == ("no_assignee", "no_repository", "no_machine")
                first = await pair("Mac")
                assert await check() == "never_connected"

            def beat(**fields):
                return machines.Heartbeat.model_validate({"type": "heartbeat", **fields})

            token = first["token"]
            await _heartbeat(factory, token, beat())
            async with factory() as db:
                assert (await jobs.readiness(db, ws, issues["task"], owner))["state"] == "claude_missing"
            await _heartbeat(factory, token, beat(claudeVersion="2.1"))
            async with factory() as db:
                assert (await jobs.readiness(db, ws, issues["task"], owner))["state"] == "claude_signed_out"
            await _heartbeat(factory, token, beat(claudeVersion="2.1", claudeLoggedIn=True))
            async with factory() as db:
                assert (await jobs.readiness(db, ws, issues["task"], owner))["state"] == "repository_unmapped"
            ready = beat(claudeVersion="2.1", claudeLoggedIn=True, repos=["git@github.com:acme/web.git"])
            ack = await _heartbeat(factory, token, ready)
            assert ack["job"] is None and ack["release"] == []
            async with factory() as db:
                result = await jobs.readiness(db, ws, issues["task"], dev)
                assert result["state"] == "ready" and result["repositories"][0]["mapped"]
                await db.execute(text("UPDATE developer_machines SET last_seen_at=last_seen_at - interval '5 minutes' WHERE id=:id"), {"id": first["machine"]["id"]})
                await db.commit()
                assert (await jobs.readiness(db, ws, issues["task"], dev))["state"] == "offline"

                # Only the assignee or an admin queues; one open job per task.
                # VI: Chỉ assignee hoặc admin được xếp job; mỗi task một job đang mở.
                await _status(403, jobs.create_job(db, ws, other, jobs.JobInput(issueId=issues["task"])))
                job = await jobs.create_job(db, ws, dev, jobs.JobInput(issueId=issues["task"]))
                assert job["status"] == "QUEUED" and job["repositoryName"] == "web"
                await _status(409, jobs.create_job(db, ws, owner, jobs.JobInput(issueId=issues["task"])))
                await _status(409, jobs.create_job(db, ws, owner, jobs.JobInput(issueId=issues["unassigned"])))
                assert (await jobs.readiness(db, ws, issues["task"], dev))["openJob"]["id"] == job["id"]

            second = await pair_again(factory, machines, dev)
            # The machine must say it can run jobs, and only the active machine gets work.
            # VI: Máy phải báo chạy được job, và chỉ máy active mới nhận việc.
            assert (await _heartbeat(factory, token, ready))["job"] is None
            runner = beat(claudeVersion="2.1", claudeLoggedIn=True, repos=["https://github.com/acme/web"], canRun=True)
            assert (await _heartbeat(factory, second["token"], runner))["job"] is None
            async with factory() as db:
                await machines.activate(db, dev, second["machine"]["id"])
                # Readiness now follows the newly active machine, which already reported itself.
                # VI: Kiểm tra giờ theo máy vừa được đặt active, máy này đã báo trạng thái trước đó.
                assert (await jobs.readiness(db, ws, issues["task"], dev))["machine"]["name"] == "Windows"
            assert (await _heartbeat(factory, token, runner))["job"] is None
            offered = (await _heartbeat(factory, second["token"], runner))["job"]
            assert offered["id"] == job["id"] and offered["identifier"] == "AIJ-1"
            assert offered["repository"] == {"name": "web", "url": "github.com/acme/web", "baseBranch": "main"}
            holding = beat(claudeVersion="2.1", claudeLoggedIn=True, repos=["https://github.com/acme/web"], canRun=True, jobs=[job["id"]])
            assert await _heartbeat(factory, second["token"], holding) | {"machineId": None} == {
                "type": "ack", "machineId": None, "active": True, "job": None, "release": []
            }

            # Expired leases requeue the job; the third expiry fails it with a comment.
            # VI: Lease hết hạn đưa job về hàng đợi; lần hết hạn thứ ba đánh lỗi kèm comment.
            for attempt in (1, 2, 3):
                async with factory() as db:
                    await db.execute(text("UPDATE agent_jobs SET lease_expires_at=now() - interval '1 minute' WHERE id=:id"), {"id": job["id"]})
                    await db.commit()
                again = (await _heartbeat(factory, second["token"], runner))["job"]
                if attempt < 3:
                    assert again["id"] == job["id"] and again["attempt"] == attempt + 1
            async with factory() as db:
                [failed] = await jobs.list_jobs(db, ws, issues["task"], dev)
                comment = (await db.execute(text("SELECT author_id,content FROM comments WHERE issue_id=:i"), {"i": issues["task"]})).one()
            assert failed["status"] == "FAILED" and "3" in failed["error"]
            assert comment.author_id == dev["id"] and "AI job failed" in comment.content

            # Cancelling tells the holding machine to drop the job.
            # VI: Huỷ job thì máy đang giữ được báo bỏ job.
            async with factory() as db:
                fresh = await jobs.create_job(db, ws, owner, jobs.JobInput(issueId=issues["task"], repositoryId=repo))
            assert (await _heartbeat(factory, second["token"], runner))["job"]["id"] == fresh["id"]
            async with factory() as db:
                await _status(403, jobs.cancel_job(db, ws, fresh["id"], other))
                assert (await jobs.cancel_job(db, ws, fresh["id"], owner))["status"] == "CANCELED"
                await _status(409, jobs.cancel_job(db, ws, fresh["id"], owner))
            dropped = beat(canRun=True, repos=["https://github.com/acme/web"], claudeVersion="2.1", claudeLoggedIn=True, jobs=[fresh["id"]])
            assert (await _heartbeat(factory, second["token"], dropped)) | {"machineId": None} == {
                "type": "ack", "machineId": None, "active": True, "job": None, "release": [fresh["id"]]
            }

            async with factory() as db:
                await db.execute(text("DELETE FROM audit_logs WHERE actor_id = ANY(:ids)"), {"ids": [owner["id"], dev["id"]]})
                await db.commit()

    async def pair_again(factory, machines, dev):
        async with factory() as db:
            started = await machines.start_pairing(db, SECRET, "ip", "http://web", machines.PairingStart(name="Windows"))
            await machines.approve_pairing(db, SECRET, dev, started["userCode"])
            return await machines.exchange_pairing(db, started["deviceCode"])

    asyncio.run(run())


@pytest.mark.skipif(not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database not configured")
def test_job_reports_move_the_task_and_comment():
    from app.modules.agent_jobs import service as jobs
    from app.modules.developer_machines import service as machines
    from app.modules.developer_machines.connection import _heartbeat, _job_report
    from tests.seeded_workspace import seeded_workspace

    async def run():
        async with seeded_workspace() as (factory, workspace, member):
            async with factory() as db:
                seed, owner = await workspace(db)
                ws, team = seed["workspace_id"], seed["team_id"]
                dev = await member(db, ws, team=team, name="Dev")
                now = utcnow()
                project, repo, issue = cuid(), cuid(), cuid()
                await db.execute(text("INSERT INTO projects(id,workspace_id,team_id,name,identifier,created_at,updated_at) VALUES (:id,:w,:t,'Shop','S',:now,:now)"),
                                 {"id": project, "w": ws, "t": team, "now": now})
                await db.execute(text("""INSERT INTO project_repositories(id,workspace_id,project_id,name,repository_url,base_branch)
                    VALUES (:id,:w,:p,'web','https://github.com/acme/web.git','main')"""), {"id": repo, "w": ws, "p": project})
                await db.execute(text("""INSERT INTO issue_statuses(id,workspace_id,team_id,name,category,color,position,created_at,updated_at)
                    VALUES (:id,:w,:t,'Technical Review','STARTED','#888',50,:now,:now)"""), {"id": cuid(), "w": ws, "t": team, "now": now})
                todo = (await db.execute(text("SELECT id FROM issue_statuses WHERE workspace_id=:w AND category='UNSTARTED' LIMIT 1"), {"w": ws})).scalar_one()
                await db.execute(text("""INSERT INTO issues(id,workspace_id,team_id,status_id,identifier,number,title,description,project_id,assignee_id,creator_id,created_at,updated_at)
                    VALUES (:id,:w,:t,:s,'AIR-1',1,'Fix checkout','Totals are wrong',:p,:a,:u,:now,:now)"""),
                                 {"id": issue, "w": ws, "t": team, "s": todo, "p": project, "a": dev["id"], "u": owner["id"], "now": now})
                await db.execute(text("""INSERT INTO comments(id,issue_id,author_id,content,created_at,updated_at)
                    VALUES (:id,:i,:u,'Repro: add two items',:now,:now)"""), {"id": cuid(), "i": issue, "u": owner["id"], "now": now})
                await db.commit()
                tokens = []
                for name in ("Mac", "Spare"):
                    started = await machines.start_pairing(db, SECRET, "ip", "http://web", machines.PairingStart(name=name))
                    await machines.approve_pairing(db, SECRET, dev, started["userCode"])
                    tokens.append((await machines.exchange_pairing(db, started["deviceCode"]))["token"])

            runner = machines.Heartbeat.model_validate({
                "type": "heartbeat", "claudeVersion": "2.1", "claudeLoggedIn": True,
                "repos": ["https://github.com/acme/web"], "canRun": True,
            })
            await _heartbeat(factory, tokens[0], runner)
            async with factory() as db:
                job = await jobs.create_job(db, ws, dev, jobs.JobInput(issueId=issue))
            offered = (await _heartbeat(factory, tokens[0], runner))["job"]
            assert offered["description"] == "Totals are wrong" and offered["project"] == "Shop"
            assert offered["comments"] == [{"author": owner["name"], "content": "Repro: add two items"}]

            def report(**fields):
                return jobs.JobUpdate.model_validate({"type": "job", "id": job["id"], **fields})

            # Another machine of the same user does not hold the job and cannot report on it.
            # VI: Máy khác của cùng user không giữ job nên không báo cáo được.
            assert (await _job_report(factory, tokens[1], report(status="RUNNING", step="branch")))["ok"] is False
            assert (await _job_report(factory, tokens[0], report(status="RUNNING", step="branch")))["ok"] is True
            async with factory() as db:
                ready = await jobs.readiness(db, ws, issue, dev)
                status = (await db.execute(text("SELECT s.name FROM issues i JOIN issue_statuses s ON s.id=i.status_id WHERE i.id=:i"), {"i": issue})).scalar_one()
            assert ready["openJob"]["status"] == "RUNNING" and ready["openJob"]["step"] == "branch"
            assert status == "In Progress"
            missing = await _job_report(factory, tokens[0], report(status="SUCCEEDED"))
            assert missing["ok"] is False and "pull request" in missing["error"]
            done = await _job_report(factory, tokens[0], report(status="SUCCEEDED", prUrl="https://github.com/acme/web/pull/7", summary="Fixed totals."))
            assert done["ok"] is True
            assert (await _job_report(factory, tokens[0], report(status="RUNNING", step="testing")))["ok"] is False
            async with factory() as db:
                ready = await jobs.readiness(db, ws, issue, dev)
                status = (await db.execute(text("SELECT s.name FROM issues i JOIN issue_statuses s ON s.id=i.status_id WHERE i.id=:i"), {"i": issue})).scalar_one()
                comment = (await db.execute(text("SELECT id,author_id,content FROM comments WHERE issue_id=:i AND author_id=:u"), {"i": issue, "u": dev["id"]})).one()
                marked = (await db.execute(text("SELECT data->>'source', data->'agent'->>'name' FROM activities WHERE type='comment.created' AND data->>'commentId'=:c"), {"c": comment.id})).one()
            assert marked[0] == "AI" and marked[1].startswith("Claude Code · ")
            assert ready["openJob"] is None and ready["lastJob"]["prUrl"] == "https://github.com/acme/web/pull/7"
            assert status == "Technical Review" and "pull/7" in comment.content and "Fixed totals." in comment.content
            with pytest.raises(ValueError):
                report(status="SUCCEEDED", prUrl="javascript:alert(1)")

            async with factory() as db:
                second = await jobs.create_job(db, ws, dev, jobs.JobInput(issueId=issue))
            assert (await _heartbeat(factory, tokens[0], runner))["job"]["id"] == second["id"]
            failed = jobs.JobUpdate.model_validate({"type": "job", "id": second["id"], "status": "FAILED", "error": "Tests failed.", "log": "1 failed"})
            assert (await _job_report(factory, tokens[0], failed))["ok"] is True
            async with factory() as db:
                last = (await jobs.readiness(db, ws, issue, dev))["lastJob"]
            assert (last["status"], last["error"], last["log"]) == ("FAILED", "Tests failed.", "1 failed")

            # Follow-ups continue on a pull request the task already has, only on agents that support them.
            # VI: Job tiếp tục làm trên pull request task đã có, chỉ giao cho agent hỗ trợ.
            pull = "https://github.com/acme/web/pull/7"
            async with factory() as db:
                ready = await jobs.readiness(db, ws, issue, dev)
                assert ready["pullRequests"] == [{"url": pull, "title": None, "repositoryId": repo}]
                await _status(400, jobs.create_job(db, ws, dev, jobs.JobInput(issueId=issue, kind="FIX_CONFLICTS", prUrl="https://github.com/acme/web/pull/8")))
                await _status(400, jobs.create_job(db, ws, dev, jobs.JobInput(issueId=issue, kind="ADDRESS_REVIEW")))
                follow = await jobs.create_job(db, ws, dev, jobs.JobInput(issueId=issue, kind="FIX_CONFLICTS", prUrl=pull))
            assert follow["kind"] == "FIX_CONFLICTS" and follow["prUrl"] == pull
            assert (await _heartbeat(factory, tokens[0], runner))["job"] is None
            current = runner.model_copy(update={"agentVersion": "0.2.0"})
            offered = (await _heartbeat(factory, tokens[0], current))["job"]
            assert (offered["id"], offered["kind"], offered["pullRequest"]) == (follow["id"], "FIX_CONFLICTS", pull)
            merged = jobs.JobUpdate.model_validate({"type": "job", "id": follow["id"], "status": "SUCCEEDED", "prUrl": pull, "summary": "Merged main."})
            assert (await _job_report(factory, tokens[0], merged))["ok"] is True
            async with factory() as db:
                latest = (await db.execute(text("SELECT content FROM comments WHERE issue_id=:i ORDER BY created_at DESC LIMIT 1"), {"i": issue})).scalar_one()
            assert "resolved the conflicts" in latest and "Merged main." in latest
            assert jobs.pull_request_repository("https://dev.azure.com/o/p/_git/web/pullrequest/12") == "dev.azure.com/o/p/_git/web"

            # `@Claude` in a comment queues a job on the open pull request with the comment as the request;
            # the comment is kept when the writer may not hand the task to AI.
            # VI: `@Claude` trong comment xếp job trên pull request đang mở với comment làm yêu cầu; comment
            # VI: vẫn được giữ khi người viết không được giao task cho AI.
            from app.modules.work_items.comments_api import (
                create_comment as post_comment,
            )
            from app.modules.work_items.contracts import CreateCommentInput

            async def say(user, content):
                async with factory() as db:
                    return await post_comment(CreateCommentInput(workspaceId=ws, issueId=issue, content=content), user, db)

            async with factory() as db:
                other = await member(db, ws, team=team, name="Other")
                await db.commit()
            assert "agentJob" not in await say(dev, "Looks fine, emailing claude@acme.com")
            refused = await say(other, "@Claude please rename total")
            assert refused["data"]["content"] == "@Claude please rename total" and "assignee" in refused["agentJobError"]
            asked = await say(dev, "@claude rename total to grandTotal")
            assert (asked["agentJob"]["kind"], asked["agentJob"]["prUrl"]) == ("REQUEST", pull)
            assert (await _heartbeat(factory, tokens[0], current))["job"] is None
            newest = runner.model_copy(update={"agentVersion": "0.3.0"})
            offered = (await _heartbeat(factory, tokens[0], newest))["job"]
            assert (offered["kind"], offered["pullRequest"]) == ("REQUEST", pull)
            assert offered["request"] == {"author": "Dev", "content": "@claude rename total to grandTotal"}
            busy = await say(dev, "@Claude also fix the tests")
            assert "already has an AI job" in busy["agentJobError"]
            renamed = jobs.JobUpdate.model_validate({"type": "job", "id": offered["id"], "status": "SUCCEEDED", "prUrl": pull, "summary": "Renamed."})
            assert (await _job_report(factory, tokens[0], renamed))["ok"] is True
            async with factory() as db:
                latest = (await db.execute(text("SELECT content FROM comments WHERE issue_id=:i ORDER BY created_at DESC LIMIT 1"), {"i": issue})).scalar_one()
            assert "did what the comment asked" in latest

            async with factory() as db:
                await db.execute(text("DELETE FROM audit_logs WHERE actor_id = ANY(:ids)"), {"ids": [owner["id"], dev["id"], other["id"]]})
                await db.commit()

    asyncio.run(run())
