from __future__ import annotations

from fastapi import Depends, Query, Request
from fastapi.responses import Response

from ...core.errors import ApiError
from ...core.utc_responses import UtcAPIRouter as APIRouter
from ...db.session import get_session
from ..access.membership import workspace_role
from ..attachments.api import sandboxed_html
from ..identity.auth import current_user
from ..mcp.domain import Principal
from ..mcp.policy import AccessPolicy
from . import service
from .checks import check_screens
from .contracts import (
    CommentInput,
    FlowInput,
    KitInput,
    PositionInput,
    UpsertScreensInput,
)

router = APIRouter(prefix="/api/v1/ui-map", tags=["ui-map"])

# A click on a `data-goto` element tells the UI Map player which screen to open; the player only
# trusts messages from its own iframe, and the key is all the page sends.
# VI: Bấm vào phần tử `data-goto` báo cho trình chạy UI Map biết màn hình cần mở; trình chạy chỉ
# VI: tin message từ iframe của chính nó, và trang chỉ gửi đúng key.
GOTO_SCRIPT = (
    "<script>document.addEventListener('click',function(e){var t=e.target&&e.target.closest&&"
    "e.target.closest('[data-goto]');if(t){e.preventDefault();"
    "parent.postMessage({flowieGoto:t.getAttribute('data-goto')},'*')}},true)</script>"
)


async def _policy(db, workspace: str, user) -> AccessPolicy:
    await workspace_role(db, workspace, user["id"])
    return AccessPolicy(db, Principal("", workspace, user, frozenset(), (), ()))


@router.get("/repositories/{repository_id}/canvas")
async def get_canvas(repository_id: str, workspaceId: str = Query(min_length=1), user=Depends(current_user), db=Depends(get_session)):
    return {"data": await service.canvas(await _policy(db, workspaceId, user), repository_id)}


@router.post("/screens")
async def upsert_screens(payload: UpsertScreensInput, workspaceId: str = Query(min_length=1), user=Depends(current_user), db=Depends(get_session)):
    data = await service.upsert_screens(await _policy(db, workspaceId, user), payload)
    await db.commit()
    return {"data": data}


@router.get("/issues/{issue_id}/proposals")
async def list_issue_proposals(issue_id: str, workspaceId: str = Query(min_length=1), user=Depends(current_user), db=Depends(get_session)):
    return {"data": await service.issue_proposals(await _policy(db, workspaceId, user), issue_id)}


@router.get("/screens/{screen_id}")
async def get_screen(screen_id: str, workspaceId: str = Query(min_length=1), version: int | None = Query(default=None, ge=1),
                     revisionId: str | None = Query(default=None, min_length=1), user=Depends(current_user), db=Depends(get_session)):
    return {"data": await service.screen(await _policy(db, workspaceId, user), screen_id, version=version, revision_id=revisionId)}


@router.get("/screens/{screen_id}/preview")
async def preview_screen(screen_id: str, request: Request, workspaceId: str = Query(min_length=1), version: int | None = Query(default=None, ge=1),
                         revisionId: str | None = Query(default=None, min_length=1), user=Depends(current_user), db=Depends(get_session)) -> Response:
    # Same rule as HTML attachments (DTD-547): a screen only ever renders inside Flowie's iframe.
    # VI: Cùng quy tắc với tệp HTML đính kèm (DTD-547): màn hình chỉ hiển thị trong iframe của Flowie.
    if request.headers.get("sec-fetch-dest") != "iframe":
        raise ApiError(403, "Open this screen from the UI Map.", "Forbidden")
    found = await service.screen(await _policy(db, workspaceId, user), screen_id, version=version, revision_id=revisionId)
    head = await service.kit_head(db, found["repositoryId"])
    return sandboxed_html(found["html"], request.app.state.settings.app_url, GOTO_SCRIPT + head)


@router.get("/repositories/{repository_id}/check")
async def check(repository_id: str, workspaceId: str = Query(min_length=1), issueId: str | None = Query(default=None, min_length=1),
                user=Depends(current_user), db=Depends(get_session)):
    return {"data": await check_screens(await _policy(db, workspaceId, user), repository_id, issueId)}


@router.get("/repositories/{repository_id}/flows")
async def list_flows(repository_id: str, workspaceId: str = Query(min_length=1), user=Depends(current_user), db=Depends(get_session)):
    return {"data": await service.flows(await _policy(db, workspaceId, user), repository_id)}


@router.post("/flows")
async def upsert_flow(payload: FlowInput, workspaceId: str = Query(min_length=1), user=Depends(current_user), db=Depends(get_session)):
    data = await service.upsert_flow(await _policy(db, workspaceId, user), payload)
    await db.commit()
    return {"data": data}


@router.delete("/repositories/{repository_id}/flows/{key}")
async def delete_flow(repository_id: str, key: str, workspaceId: str = Query(min_length=1), user=Depends(current_user), db=Depends(get_session)):
    data = await service.delete_flow(await _policy(db, workspaceId, user), repository_id, key)
    await db.commit()
    return {"data": data}


@router.get("/repositories/{repository_id}/kit")
async def get_kit(repository_id: str, workspaceId: str = Query(min_length=1), user=Depends(current_user), db=Depends(get_session)):
    return {"data": await service.kit(await _policy(db, workspaceId, user), repository_id)}


@router.put("/repositories/{repository_id}/kit")
async def put_kit(repository_id: str, payload: KitInput, workspaceId: str = Query(min_length=1), user=Depends(current_user), db=Depends(get_session)):
    data = await service.set_kit(await _policy(db, workspaceId, user), repository_id, payload)
    await db.commit()
    return {"data": data}


@router.get("/repositories/{repository_id}/kit/preview")
async def preview_kit(repository_id: str, request: Request, workspaceId: str = Query(min_length=1), user=Depends(current_user), db=Depends(get_session)) -> Response:
    # The components page renders with the kit's own head, like every screen.
    # VI: Trang component hiển thị với head của chính kit, như mọi màn hình.
    if request.headers.get("sec-fetch-dest") != "iframe":
        raise ApiError(403, "Open the design kit from the UI Map.", "Forbidden")
    found = await service.kit(await _policy(db, workspaceId, user), repository_id)
    return sandboxed_html(found["components"], request.app.state.settings.app_url, found["head"])


@router.get("/screens/{screen_id}/comments")
async def list_comments(screen_id: str, workspaceId: str = Query(min_length=1), includeResolved: bool = False,
                        user=Depends(current_user), db=Depends(get_session)):
    return {"data": await service.comments(await _policy(db, workspaceId, user), screen_id, include_resolved=includeResolved)}


@router.post("/screens/{screen_id}/comments", status_code=201)
async def add_comment(screen_id: str, payload: CommentInput, workspaceId: str = Query(min_length=1),
                      user=Depends(current_user), db=Depends(get_session)):
    data = await service.add_comment(await _policy(db, workspaceId, user), screen_id, payload)
    await db.commit()
    return {"data": data}


@router.post("/comments/{comment_id}/resolve")
async def resolve_comment(comment_id: str, workspaceId: str = Query(min_length=1), user=Depends(current_user), db=Depends(get_session)):
    data = await service.resolve_comment(await _policy(db, workspaceId, user), comment_id)
    await db.commit()
    return {"data": data}


@router.get("/screens/{screen_id}/revisions")
async def list_revisions(screen_id: str, workspaceId: str = Query(min_length=1), user=Depends(current_user), db=Depends(get_session)):
    return {"data": await service.revisions(await _policy(db, workspaceId, user), screen_id)}


@router.post("/screens/{screen_id}/restore")
async def restore_screen(screen_id: str, version: int = Query(ge=1), workspaceId: str = Query(min_length=1), user=Depends(current_user), db=Depends(get_session)):
    data = await service.restore(await _policy(db, workspaceId, user), screen_id, version)
    await db.commit()
    return {"data": data}


@router.patch("/screens/{screen_id}/position")
async def move_screen(screen_id: str, payload: PositionInput, workspaceId: str = Query(min_length=1), user=Depends(current_user), db=Depends(get_session)):
    data = await service.move(await _policy(db, workspaceId, user), screen_id, payload.x, payload.y)
    await db.commit()
    return {"data": data}


@router.delete("/screens/{screen_id}")
async def delete_screen(screen_id: str, workspaceId: str = Query(min_length=1), user=Depends(current_user), db=Depends(get_session)):
    data = await service.delete(await _policy(db, workspaceId, user), screen_id)
    await db.commit()
    return {"data": data}


@router.post("/revisions/{revision_id}/apply")
async def apply_revision(revision_id: str, workspaceId: str = Query(min_length=1), user=Depends(current_user), db=Depends(get_session)):
    data = await service.apply_proposal(await _policy(db, workspaceId, user), revision_id)
    await db.commit()
    return {"data": data}


@router.delete("/revisions/{revision_id}")
async def discard_revision(revision_id: str, workspaceId: str = Query(min_length=1), user=Depends(current_user), db=Depends(get_session)):
    data = await service.discard_proposal(await _policy(db, workspaceId, user), revision_id)
    await db.commit()
    return {"data": data}
