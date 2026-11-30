"""UI Map: one canvas of HTML screens per project repository, with screen revisions (DTD-1105).

Reads need read access to the repository's project; writes also need a writing team role. A
task's prototype is a PROPOSED revision (one per screen and task) that becomes the screen's next
version when applied; applying refuses with 409 when the screen moved on since the proposal was
made. Functions take an `AccessPolicy` so the web API and the MCP tools (DTD-1106) share them;
none of them commits.
VI: UI Map: mỗi repository của dự án một canvas màn hình HTML, kèm revision (DTD-1105). Đọc cần
VI: quyền đọc dự án của repository; ghi cần thêm vai trò được ghi trong team. Prototype của task là
VI: revision PROPOSED (mỗi màn hình và task một bản) và thành version kế tiếp khi áp dụng; áp dụng
VI: trả 409 khi màn hình đã đổi kể từ lúc đề xuất. Các hàm nhận `AccessPolicy` để API web và tool
VI: MCP (DTD-1106) dùng chung; không hàm nào commit.
"""

from __future__ import annotations

import base64
import json
import re
from typing import Any

import httpx
from sqlalchemy.exc import IntegrityError

from ...core.clock import utcnow
from ...core.errors import ApiError
from ...core.identifiers import cuid
from ..access.projects import team_write_role
from ..attachments.api import HTML_STORAGE_SHIM
from ..audit.write import record_change
from ..mcp.domain import Principal
from ..mcp.policy import AccessPolicy
from . import queries as q
from .contracts import CommentInput, FlowInput, KitInput, UpsertScreensInput
from .outline import screen_outline

GOTO = re.compile(r"""data-goto\s*=\s*["']([^"'\s]{1,200})["']""", re.IGNORECASE)
GRID_COLUMNS, GRID_X, GRID_Y = 5, 360, 720


def screen_links(html: str) -> list[str]:
    """Keys the screen's `data-goto` elements open, in first-seen order, at most 100.
    VI: Các key mà phần tử `data-goto` của màn hình mở tới, theo thứ tự gặp đầu tiên, tối đa 100."""
    return list(dict.fromkeys(GOTO.findall(html)))[:100]


def _workspace(policy: AccessPolicy) -> str:
    return policy.principal.workspace_id


def _actor(policy: AccessPolicy) -> str:
    return policy.principal.user["id"]


async def repository(policy: AccessPolicy, repository_id: str, *, write: bool = False) -> dict:
    row = (await policy.db.execute(q.REPOSITORY_SELECT, {"id": repository_id, "workspace": _workspace(policy)})).mappings().first()
    if not row:
        raise ApiError(404, "Repository not found.", "Not Found")
    try:
        project = await policy.project(row["project_id"])
    except ApiError as error:
        raise ApiError(404, "Repository not found.", "Not Found") from error
    if write:
        await team_write_role(policy.db, project["team_id"], _actor(policy))
    return dict(row)


async def _screen(policy: AccessPolicy, screen_id: str, *, write: bool = False) -> dict:
    statement = q.SCREEN_SELECT_FOR_UPDATE if write else q.SCREEN_SELECT
    row = (await policy.db.execute(statement, {"id": screen_id, "workspace": _workspace(policy)})).mappings().first()
    if not row:
        raise ApiError(404, "Screen not found.", "Not Found")
    await repository(policy, row["repository_id"], write=write)
    return dict(row)


async def canvas(policy: AccessPolicy, repository_id: str) -> dict:
    repo = await repository(policy, repository_id)
    screens = [dict(r) for r in (await policy.db.execute(q.CANVAS_SCREENS, {"repository": repository_id})).mappings()]
    proposals: dict[str, list] = {}
    for row in (await policy.db.execute(q.CANVAS_PROPOSALS, {"repository": repository_id})).mappings():
        proposal = dict(row)
        proposals.setdefault(proposal.pop("screenId"), []).append(proposal)
    counts = {r["screenId"]: r["open"] for r in (await policy.db.execute(q.OPEN_COMMENT_COUNTS, {"repository": repository_id})).mappings()}
    for screen in screens:
        screen["proposals"] = proposals.get(screen["id"], [])
        screen["openComments"] = counts.get(screen["id"], 0)
    kit_version = (await policy.db.execute(q.KIT_SELECT, {"repository": repository_id})).mappings().first()
    return {
        "repository": {"id": repo["id"], "projectId": repo["project_id"], "name": repo["name"]},
        "kitVersion": kit_version["version"] if kit_version else 0,
        "screens": screens,
    }


async def screen(policy: AccessPolicy, screen_id: str, *, version: int | None = None, revision_id: str | None = None) -> dict:
    """The screen with the HTML of its current version, of `version`, or of one revision.
    VI: Màn hình kèm HTML của version hiện tại, của `version`, hoặc của một revision."""
    row = await _screen(policy, screen_id)
    result = {k: row[k] for k in ("id", "repository_id", "key", "name", "html", "links", "spec", "x", "y", "version")}
    result["repositoryId"] = result.pop("repository_id")
    if revision_id or version is not None:
        statement, params = (q.REVISION_SELECT, {"id": revision_id}) if revision_id else (q.REVISION_BY_VERSION, {"version": version})
        revision = (await policy.db.execute(statement, {**params, "screen": screen_id})).mappings().first()
        if not revision:
            raise ApiError(404, "Screen revision not found.", "Not Found")
        result.update(name=revision["name"], html=revision["html"], links=revision["links"], spec=revision["spec"],
                      revisionId=revision["id"], status=revision["status"], version=revision["version"])
    result["outline"] = screen_outline(result["html"])
    return result


async def revisions(policy: AccessPolicy, screen_id: str) -> list[dict]:
    await _screen(policy, screen_id)
    return [dict(r) for r in (await policy.db.execute(q.REVISIONS_SELECT, {"screen": screen_id})).mappings()]


async def _apply(policy: AccessPolicy, row: dict, *, name: str, html: str, links: list[str], spec: dict, summary: str,
                 issue_id: str | None = None, revision_id: str | None = None) -> int:
    """Makes the content the locked screen's next version and records the APPLIED revision.
    VI: Đưa nội dung thành version kế tiếp của màn hình đã khoá và ghi revision APPLIED."""
    now, version = utcnow(), row["version"] + 1
    values = {"name": name, "html": html, "links": json.dumps(links), "spec": json.dumps(spec), "actor": _actor(policy), "now": now}
    await policy.db.execute(q.SCREEN_APPLY, {**values, "id": row["id"], "version": version})
    if revision_id:
        await policy.db.execute(q.REVISION_MARK_APPLIED, {"id": revision_id, "version": version, "now": now})
    else:
        await policy.db.execute(q.REVISION_INSERT, {
            **values, "id": cuid(), "screen": row["id"], "status": "APPLIED", "version": version,
            "base": row["version"], "issue": issue_id, "summary": summary, "applied": now,
        })
    await record_change(policy.db, _workspace(policy), _actor(policy), "ui_screen.updated", "ui_screen", row["id"], fields=(row["key"], f"v{version}"))
    return version


async def upsert_screens(policy: AccessPolicy, payload: UpsertScreensInput) -> list[dict]:
    """Writes screens of one canvas; see `UpsertScreensInput`. Keys are locked in sorted order so
    two concurrent calls cannot deadlock. A task must belong to the repository's project.
    VI: Ghi các màn hình của một canvas; xem `UpsertScreensInput`. Khoá key theo thứ tự sắp xếp để
    VI: hai lời gọi song song không deadlock. Task phải thuộc dự án của repository."""
    db, actor = policy.db, _actor(policy)
    repo = await repository(policy, payload.repositoryId, write=True)
    keys = [s.key for s in payload.screens]
    if len(set(keys)) != len(keys):
        raise ApiError(400, "Each screen key may appear once per call.", "Bad Request")
    issue_id = None
    if payload.issueId:
        issue = await policy.issue(payload.issueId)
        if issue["project_id"] != repo["project_id"]:
            raise ApiError(400, "The task must belong to the repository's project.", "Bad Request")
        issue_id = issue["id"]
    count = (await db.execute(q.SCREEN_COUNT, {"repository": repo["id"]})).scalar_one()
    results = []
    for item in sorted(payload.screens, key=lambda s: s.key):
        x = item.x if item.x is not None else (count % GRID_COLUMNS) * GRID_X
        y = item.y if item.y is not None else (count // GRID_COLUMNS) * GRID_Y
        inserted = int((await db.execute(q.SCREEN_INSERT, {
            "id": cuid(), "workspace": _workspace(policy), "repository": repo["id"], "key": item.key,
            "name": item.name, "x": x, "y": y, "actor": actor,
        })).scalar_one_or_none() is not None)
        count += inserted
        row = dict((await db.execute(q.SCREEN_BY_KEY_FOR_UPDATE, {"repository": repo["id"], "key": item.key})).mappings().one())
        if not inserted and (item.x is not None or item.y is not None):
            await db.execute(q.SCREEN_MOVE, {"id": row["id"], "x": item.x if item.x is not None else row["x"], "y": item.y if item.y is not None else row["y"]})
        links = screen_links(item.html)
        spec = item.spec.model_dump(exclude_none=True) if item.spec else row["spec"]
        if issue_id is None:
            if item.expectedVersion is not None and item.expectedVersion != row["version"]:
                raise ApiError(409, f"Screen {item.key} is at version {row['version']}.", "Conflict", {"currentVersion": row["version"], "key": item.key})
            version = await _apply(policy, row, name=item.name, html=item.html, links=links, spec=spec, summary=payload.changeSummary)
            results.append({"id": row["id"], "key": item.key, "version": version, "status": "APPLIED"})
            continue
        values = {"base": row["version"], "name": item.name, "html": item.html, "links": json.dumps(links), "spec": json.dumps(spec),
                  "summary": payload.changeSummary, "actor": actor, "now": utcnow()}
        proposal = (await db.execute(q.PROPOSAL_SELECT, {"screen": row["id"], "issue": issue_id})).scalar_one_or_none()
        if proposal:
            await db.execute(q.PROPOSAL_UPDATE, {**values, "id": proposal})
        else:
            proposal = cuid()
            await db.execute(q.REVISION_INSERT, {**values, "id": proposal, "screen": row["id"], "status": "PROPOSED",
                                                 "version": None, "issue": issue_id, "applied": None})
        await record_change(db, _workspace(policy), actor, "ui_screen.proposed", "ui_screen", row["id"], fields=(item.key, issue_id))
        results.append({"id": row["id"], "key": item.key, "version": row["version"], "status": "PROPOSED", "revisionId": proposal})
    return results


async def _proposal(policy: AccessPolicy, revision_id: str) -> tuple[dict, dict]:
    screen_id = (await policy.db.execute(q.REVISION_SCREEN, {"id": revision_id})).scalar_one_or_none()
    if not screen_id:
        raise ApiError(404, "Screen revision not found.", "Not Found")
    row = await _screen(policy, screen_id, write=True)
    revision = (await policy.db.execute(q.REVISION_SELECT, {"id": revision_id, "screen": screen_id})).mappings().one()
    if revision["status"] != "PROPOSED":
        raise ApiError(409, "Only a proposed revision can be applied or discarded.", "Conflict")
    return row, dict(revision)


async def apply_proposal(policy: AccessPolicy, revision_id: str) -> dict:
    row, revision = await _proposal(policy, revision_id)
    if row["version"] != revision["base_version"]:
        raise ApiError(409, f"Screen {row['key']} changed since this proposal (now version {row['version']}).",
                       "Conflict", {"currentVersion": row["version"], "baseVersion": revision["base_version"]})
    version = await _apply(policy, row, name=revision["name"], html=revision["html"], links=revision["links"],
                           spec=revision["spec"], summary=revision["change_summary"], revision_id=revision_id)
    return {"id": row["id"], "key": row["key"], "version": version, "revisionId": revision_id}


async def discard_proposal(policy: AccessPolicy, revision_id: str) -> dict:
    """Deletes a proposal; a screen that existed only through it goes with it.
    VI: Xoá một đề xuất; màn hình chỉ tồn tại nhờ đề xuất đó cũng bị xoá theo."""
    row, _ = await _proposal(policy, revision_id)
    await policy.db.execute(q.REVISION_DELETE, {"id": revision_id})
    removed = row["version"] == 0 and not (await policy.db.execute(q.REVISION_COUNT, {"screen": row["id"]})).scalar_one()
    if removed:
        await policy.db.execute(q.SCREEN_DELETE, {"id": row["id"]})
    await record_change(policy.db, _workspace(policy), _actor(policy), "ui_screen.proposal_discarded", "ui_screen", row["id"], fields=(row["key"],))
    return {"revisionId": revision_id, "discarded": True, "screenRemoved": removed}


async def restore(policy: AccessPolicy, screen_id: str, version: int) -> dict:
    row = await _screen(policy, screen_id, write=True)
    old = (await policy.db.execute(q.REVISION_BY_VERSION, {"screen": screen_id, "version": version})).mappings().first()
    if not old:
        raise ApiError(404, "Screen version not found.", "Not Found")
    new = await _apply(policy, row, name=old["name"], html=old["html"], links=old["links"], spec=old["spec"],
                       summary=f"Restored version {version}")
    return {"id": screen_id, "key": row["key"], "version": new}


async def move(policy: AccessPolicy, screen_id: str, x: float, y: float) -> dict:
    await _screen(policy, screen_id, write=True)
    await policy.db.execute(q.SCREEN_MOVE, {"id": screen_id, "x": x, "y": y})
    return {"id": screen_id, "x": x, "y": y}


async def delete(policy: AccessPolicy, screen_id: str) -> dict:
    row: Any = await _screen(policy, screen_id, write=True)
    await policy.db.execute(q.SCREEN_DELETE, {"id": screen_id})
    await record_change(policy.db, _workspace(policy), _actor(policy), "ui_screen.deleted", "ui_screen", screen_id, fields=(row["key"],))
    return {"id": screen_id, "deleted": True}


async def issue_proposals(policy: AccessPolicy, issue_id: str) -> list[dict]:
    """A task's open proposals with the screen's current version; `conflict` marks a proposal
    made against an older version, which applying would refuse.
    VI: Các đề xuất đang mở của task kèm version hiện tại của màn hình; `conflict` đánh dấu đề
    VI: xuất dựa trên version cũ, áp dụng sẽ bị từ chối."""
    issue = await policy.issue(issue_id)
    rows = [dict(r) for r in (await policy.db.execute(q.ISSUE_PROPOSALS, {"issue": issue["id"]})).mappings()]
    for row in rows:
        row["conflict"] = row["version"] != row["baseVersion"]
    return rows


async def apply_issue_proposals(db, workspace_id: str, issue_id: str, actor_id: str) -> list[str]:
    """Applies a task's proposals when it is completed; called by `issues.update_issue`, which
    already checked the actor may change the task. A proposal whose screen moved on stays
    PROPOSED for a person to redo. Returns the keys that were applied.
    VI: Áp dụng các đề xuất của task khi task hoàn thành; `issues.update_issue` gọi hàm này sau
    VI: khi đã kiểm tra người thao tác được sửa task. Đề xuất có màn hình đã đổi thì giữ PROPOSED
    VI: để người làm lại. Trả về các key đã áp dụng."""
    policy = AccessPolicy(db, Principal("", workspace_id, {"id": actor_id}, frozenset(), (), ()))
    applied = []
    for row in [dict(r) for r in (await db.execute(q.ISSUE_PROPOSALS_FOR_UPDATE, {"issue": issue_id, "workspace": workspace_id})).mappings()]:
        revision = (await db.execute(q.REVISION_SELECT, {"id": row.pop("revision_id"), "screen": row["id"]})).mappings().one()
        if row["version"] != revision["base_version"]:
            continue
        await _apply(policy, row, name=revision["name"], html=revision["html"], links=revision["links"],
                     spec=revision["spec"], summary=revision["change_summary"], revision_id=revision["id"])
        applied.append(row["key"])
    return applied


async def kit(policy: AccessPolicy, repository_id: str) -> dict:
    """The repository's design kit; an empty kit at version 0 before the first write.
    VI: Design kit của repository; kit rỗng ở version 0 trước lần ghi đầu."""
    await repository(policy, repository_id)
    row = (await policy.db.execute(q.KIT_SELECT, {"repository": repository_id})).mappings().first()
    return {"repositoryId": repository_id, **(dict(row) if row else {"head": "", "components": "", "guidelines": "", "version": 0, "updatedAt": None})}


async def kit_head(db, repository_id: str) -> str:
    return (await db.execute(q.KIT_HEAD, {"repository": repository_id})).scalar_one_or_none() or ""


async def set_kit(policy: AccessPolicy, repository_id: str, payload: KitInput) -> dict:
    await repository(policy, repository_id, write=True)
    await policy.db.execute(q.KIT_ENSURE, {"repository": repository_id})
    row = (await policy.db.execute(q.KIT_LOCK, {"repository": repository_id})).mappings().one()
    if row["version"] != payload.expectedVersion:
        raise ApiError(409, f"The design kit is at version {row['version']}.", "Conflict", {"currentVersion": row["version"]})
    version = row["version"] + 1
    await policy.db.execute(q.KIT_UPDATE, {
        "repository": repository_id, "version": version, "actor": _actor(policy), "now": utcnow(),
        "head": row["head"] if payload.head is None else payload.head,
        "components": row["components"] if payload.components is None else payload.components,
        "guidelines": row["guidelines"] if payload.guidelines is None else payload.guidelines,
    })
    await record_change(policy.db, _workspace(policy), _actor(policy), "ui_kit.updated", "project_repository", repository_id, fields=(f"v{version}",))
    return {"repositoryId": repository_id, "version": version}


async def flows(policy: AccessPolicy, repository_id: str) -> list[dict]:
    await repository(policy, repository_id)
    return [dict(r) for r in (await policy.db.execute(q.FLOWS_SELECT, {"repository": repository_id})).mappings()]


async def upsert_flow(policy: AccessPolicy, payload: FlowInput) -> dict:
    """Creates or replaces a flow; a task must belong to the repository's project.
    VI: Tạo hoặc thay một luồng; task phải thuộc dự án của repository."""
    repo = await repository(policy, payload.repositoryId, write=True)
    issue_id = None
    if payload.issueId:
        issue = await policy.issue(payload.issueId)
        if issue["project_id"] != repo["project_id"]:
            raise ApiError(400, "The task must belong to the repository's project.", "Bad Request")
        issue_id = issue["id"]
    row = (await policy.db.execute(q.FLOW_LOCK, {"repository": repo["id"], "key": payload.key})).mappings().first()
    current = row["version"] if row else 0
    if current != payload.expectedVersion:
        raise ApiError(409, f"Flow {payload.key} is at version {current}.", "Conflict", {"currentVersion": current})
    values = {
        "name": payload.name, "description": payload.description, "fds": payload.fdsRef,
        "steps": json.dumps([step.model_dump(exclude_none=True) for step in payload.steps]),
        "issue": issue_id, "actor": _actor(policy),
    }
    if row:
        version = (await policy.db.execute(q.FLOW_UPDATE, {**values, "id": row["id"], "now": utcnow()})).scalar_one()
        flow_id = row["id"]
    else:
        flow_id, version = cuid(), 1
        try:
            async with policy.db.begin_nested():
                await policy.db.execute(q.FLOW_INSERT, {**values, "id": flow_id, "workspace": _workspace(policy),
                                                        "repository": repo["id"], "key": payload.key})
        except IntegrityError as error:
            raise ApiError(409, f"Flow {payload.key} was just created by someone else.", "Conflict", {"currentVersion": 1}) from error
    await record_change(policy.db, _workspace(policy), _actor(policy), "ui_flow.updated", "ui_flow", flow_id, fields=(payload.key, f"v{version}"))
    return {"id": flow_id, "key": payload.key, "version": version}


async def delete_flow(policy: AccessPolicy, repository_id: str, key: str) -> dict:
    await repository(policy, repository_id, write=True)
    flow_id = (await policy.db.execute(q.FLOW_DELETE, {"repository": repository_id, "key": key})).scalar_one_or_none()
    if not flow_id:
        raise ApiError(404, "Flow not found.", "Not Found")
    await record_change(policy.db, _workspace(policy), _actor(policy), "ui_flow.deleted", "ui_flow", flow_id, fields=(key,))
    return {"key": key, "deleted": True}


async def comments(policy: AccessPolicy, screen_id: str, *, include_resolved: bool = False) -> list[dict]:
    """A screen's comments oldest first; resolved threads only when asked.
    VI: Các góp ý của màn hình, cũ trước; thread đã xử lý chỉ khi được yêu cầu."""
    await _screen(policy, screen_id)
    return [dict(r) for r in (await policy.db.execute(q.COMMENTS_SELECT, {"screen": screen_id, "all": include_resolved})).mappings()]


async def add_comment(policy: AccessPolicy, screen_id: str, payload: CommentInput) -> dict:
    """Anyone who can read the screen may comment: feedback does not change the design. A reply
    joins its thread's first comment and carries no pin.
    VI: Ai đọc được màn hình đều góp ý được: góp ý không đổi thiết kế. Trả lời gắn vào góp ý đầu
    VI: thread và không có ghim."""
    row = await _screen(policy, screen_id)
    parent_id = None
    if payload.parentId:
        parent = (await policy.db.execute(q.COMMENT_SELECT, {"id": payload.parentId, "workspace": _workspace(policy)})).mappings().first()
        if not parent or parent["screen_id"] != screen_id:
            raise ApiError(404, "Comment not found on this screen.", "Not Found")
        parent_id = parent["parent_id"] or parent["id"]
    if payload.revisionId and not (await policy.db.execute(q.REVISION_SELECT, {"id": payload.revisionId, "screen": screen_id})).first():
        raise ApiError(404, "Screen revision not found.", "Not Found")
    comment_id = cuid()
    await policy.db.execute(q.COMMENT_INSERT, {
        "id": comment_id, "workspace": _workspace(policy), "screen": screen_id, "revision": payload.revisionId,
        "parent": parent_id, "x": None if parent_id else payload.x, "y": None if parent_id else payload.y,
        "body": payload.body.strip(), "author": _actor(policy), "now": utcnow(),
    })
    await record_change(policy.db, _workspace(policy), _actor(policy), "ui_screen.commented", "ui_screen", screen_id, fields=(row["key"],))
    return {"id": comment_id, "screenId": screen_id, "parentId": parent_id}


async def resolve_comment(policy: AccessPolicy, comment_id: str) -> dict:
    """Marks a thread resolved; its author or someone who may change the screen can.
    VI: Đánh dấu thread đã xử lý; người viết hoặc người được sửa màn hình mới làm được."""
    found = (await policy.db.execute(q.COMMENT_SELECT, {"id": comment_id, "workspace": _workspace(policy)})).mappings().first()
    if not found:
        raise ApiError(404, "Comment not found.", "Not Found")
    if found["parent_id"]:
        found = (await policy.db.execute(q.COMMENT_SELECT, {"id": found["parent_id"], "workspace": _workspace(policy)})).mappings().one()
    # The person who opened the thread may close it; anyone else needs to be able to change the screen.
    # VI: Người mở thread được đóng nó; người khác cần có quyền sửa màn hình.
    await _screen(policy, found["screen_id"], write=found["author_id"] != _actor(policy))
    await policy.db.execute(q.COMMENT_RESOLVE, {"id": found["id"], "now": utcnow(), "actor": _actor(policy)})
    return {"id": found["id"], "resolved": True}


RENDER_SIZES = {"desktop": (1280, 800), "mobile": (390, 844)}


async def render(policy: AccessPolicy, settings, screen_id: str, *, version: int | None = None,
                 revision_id: str | None = None, device: str = "desktop", full_page: bool = False) -> dict:
    """A PNG of the screen as people would see it, with the design kit, from the ui-renderer
    service (DTD-1128); 503 when the server has none.
    VI: Ảnh PNG của màn hình như người dùng thấy, kèm design kit, từ service ui-renderer
    VI: (DTD-1128); trả 503 khi server không có service này."""
    if not settings.ui_renderer_url:
        raise ApiError(503, "Screen rendering is not set up on this server.", "Service Unavailable")
    found = await screen(policy, screen_id, version=version, revision_id=revision_id)
    head = HTML_STORAGE_SHIM + await kit_head(policy.db, found["repositoryId"])
    doctype = re.match(r"\ufeff?\s*<!doctype[^>]*>", found["html"], re.IGNORECASE)
    cut = doctype.end() if doctype else 0
    width, height = RENDER_SIZES[device]
    headers = {"Authorization": f"Bearer {settings.ui_renderer_token}"} if settings.ui_renderer_token else {}
    try:
        async with httpx.AsyncClient(timeout=25) as client:
            response = await client.post(f"{settings.ui_renderer_url}/render", headers=headers, json={
                "html": found["html"][:cut] + head + found["html"][cut:], "width": width, "height": height, "fullPage": full_page,
            })
    except httpx.HTTPError as error:
        raise ApiError(502, "The screen renderer did not answer.", "Bad Gateway") from error
    if response.status_code != 200:
        raise ApiError(502, f"The screen renderer failed ({response.status_code}).", "Bad Gateway")
    return {
        "screenId": screen_id, "key": found["key"], "version": found["version"], "revisionId": found.get("revisionId"),
        "device": device, "mimeType": "image/png", "size": len(response.content),
        "imageBase64": base64.b64encode(response.content).decode("ascii"),
    }


async def move_many(policy: AccessPolicy, repository_id: str, positions: list) -> dict:
    """Places several screens of one canvas at once (DTD-1143): positions only, no new version.
    Every screen must belong to the repository, otherwise nothing moves (404).
    VI: Đặt vị trí nhiều màn hình của một canvas cùng lúc (DTD-1143): chỉ vị trí, không tạo version
    VI: mới. Mọi màn hình phải thuộc repository, nếu không thì không màn hình nào bị dời (404)."""
    await repository(policy, repository_id, write=True)
    ids = [p.screenId for p in positions]
    if len(set(ids)) != len(ids):
        raise ApiError(400, "Each screen may appear once per call.", "Bad Request")
    found = set((await policy.db.execute(q.SCREENS_ON_CANVAS, {"repository": repository_id, "ids": ids})).scalars().all())
    if len(found) != len(ids):
        missing = sorted(set(ids) - found)[:5]
        raise ApiError(404, f"Screens not on this canvas: {', '.join(missing)}.", "Not Found")
    await policy.db.execute(q.SCREENS_MOVE, {
        "repository": repository_id, "ids": ids, "xs": [p.x for p in positions], "ys": [p.y for p in positions],
    })
    await record_change(policy.db, _workspace(policy), _actor(policy), "ui_screen.moved", "project_repository", repository_id, fields=(str(len(ids)),))
    return {"repositoryId": repository_id, "moved": len(ids)}
