from __future__ import annotations

from typing import Annotated, Any

from fastapi import Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.clock import utcnow
from ...core.errors import ApiError
from ...core.utc_responses import UtcAPIRouter as APIRouter
from ...db.session import get_session
from ..identity.auth import current_user
from .commands import (
    REMOVE_COMMENT_UPDATE_COMMENTS,
    TOGGLE_COMMENT_REACTION_DELETE_COMMENT_REACTIONS,
    TOGGLE_COMMENT_REACTION_INSERT_COMMENT_REACTIONS,
)
from .comment_repository import (
    _comment,
    _reaction_summary,
)
from .contracts import (
    CommentInput,
    CreateCommentInput,
)
from .issue_queries import issue_row
from .queries import (
    COMMENT_REVISIONS_SELECT_COMMENT_REVISIONS,
)

router = APIRouter(prefix='/api/v1/_native/comments', tags=['native-comments'])
# Comments have no web UI adapter switched yet. Expose the audited native
# contract now so the later Issue-detail cutover does not depend on the
# legacy facade, while keeping the current presentation untouched.
# VI: Bình luận chưa có adapter giao diện web nào được chuyển. Mở sẵn contract
# native đã kiểm tra để việc chuyển màn chi tiết Issue sau này không phụ thuộc
# facade cũ, đồng thời giữ nguyên giao diện hiện tại.
public_router = APIRouter(prefix='/api/v1/comments', tags=['comments'])






class ToggleReactionInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    emoji: str = Field(min_length=1, max_length=32)


@public_router.get('/mentions')
async def mention_members(workspaceId: str = Query(min_length=1), issueId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict:
    from .comment_mentions import mention_options
    issue = await issue_row(db, issueId, workspaceId, user['id'])
    return {'data': await mention_options(db, issue)}


@public_router.get('/{comment_id}/revisions')
async def comment_revisions(comment_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict:
    await _comment(db, comment_id, workspaceId, user['id'])
    rows = (await db.execute(COMMENT_REVISIONS_SELECT_COMMENT_REVISIONS, {'id': comment_id})).mappings()
    return {'data': [dict(row) for row in rows]}










@router.get('')
@public_router.get('')
async def list_comments(
    workspaceId: str = Query(min_length=1), issueId: str = Query(min_length=1),
    user: Any = Depends(current_user), db: AsyncSession = Depends(get_session), *,
    # FastAPI injects the request through the plain `Request` annotation; None is only for direct
    # calls outside a request, which read settings from the environment.
    # VI: FastAPI inject request qua annotation `Request` thuần; None chỉ dành cho lời gọi trực tiếp
    # VI: ngoài request, khi đó settings lấy từ biến môi trường.
    request: Request = None,  # type: ignore[assignment]
    limit: Annotated[int, Query(ge=1,le=100)] = 50,
    cursor: Annotated[str | None, Query(max_length=2000)] = None,
    threaded: bool = False,
    parentCommentId: Annotated[str | None, Query(min_length=1,max_length=100)] = None,
) -> dict:
    from ...core.config import Settings
    from .collaboration_feed import comment_page
    settings = request.app.state.settings if request else Settings.from_environment()
    return await comment_page(db, workspaceId, issueId, user['id'], settings.auth_jwt_secret,
        limit=limit,cursor=cursor,threaded=threaded,parent_id=parentCommentId)


@router.post('')
@public_router.post('')
async def create_comment(
    payload: CreateCommentInput,
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    from ...db.mutations import commit_mutation
    from ..agent_jobs.service import request_from_comment
    from .comments import create_comment as operation

    result: dict[str, Any] = await commit_mutation(db, lambda: operation(payload=payload, user=user, db=db))
    # `@Claude` hands the task to AI with the comment as the request. The comment is already saved, so
    # a refusal comes back as `agentJobError` for the writer instead of losing what they wrote.
    # VI: `@Claude` giao task cho AI với comment làm yêu cầu. Comment đã được lưu, nên lỗi được trả về
    # VI: dạng `agentJobError` cho người viết thay vì làm mất nội dung họ viết.
    try:
        job = await request_from_comment(db, payload.workspaceId, user, payload.issueId, result["data"]["content"])
    except ApiError as error:
        await db.rollback()
        return {**result, "agentJobError": error.message}
    return {**result, "agentJob": job} if job else result


@router.patch('/{comment_id}')
@public_router.patch('/{comment_id}')
async def update_comment(
    comment_id: str,
    payload: CommentInput,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    from ...db.mutations import commit_mutation
    from .comments import update_comment as operation

    return await commit_mutation(db, lambda: operation(comment_id=comment_id, payload=payload, workspaceId=workspaceId, user=user, db=db))


@router.delete('/{comment_id}')
@public_router.delete('/{comment_id}')
async def remove_comment(
    comment_id: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    current = await _comment(db, comment_id, workspaceId, user['id'])
    if current['authorId'] != user['id']:
        raise ApiError(403, 'Only the comment author can delete it.', 'Forbidden')
    now = utcnow()
    await db.execute(REMOVE_COMMENT_UPDATE_COMMENTS, {'comment_id': comment_id, 'now': now})
    await db.commit()
    return {'data': {**current, 'deletedAt': now}}


@router.get('/{comment_id}/reactions')
@public_router.get('/{comment_id}/reactions')
async def comment_reactions(
    comment_id: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, list[dict[str, Any]]]:
    await _comment(db, comment_id, workspaceId, user['id'])
    return {'data': await _reaction_summary(db, comment_id, user['id'])}


@router.post('/{comment_id}/reactions/toggle')
@public_router.post('/{comment_id}/reactions/toggle')
async def toggle_comment_reaction(
    comment_id: str,
    payload: ToggleReactionInput,
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, list[dict[str, Any]]]:
    await _comment(db, comment_id, payload.workspaceId, user['id'])
    emoji = payload.emoji.strip()
    result = await db.execute(
        TOGGLE_COMMENT_REACTION_DELETE_COMMENT_REACTIONS,
        {'comment_id': comment_id, 'user_id': user['id'], 'emoji': emoji},
    )
    if result.scalar_one_or_none() is None:
        await db.execute(
            TOGGLE_COMMENT_REACTION_INSERT_COMMENT_REACTIONS,
            {'comment_id': comment_id, 'user_id': user['id'], 'emoji': emoji},
        )
    await db.commit()
    return {'data': await _reaction_summary(db, comment_id, user['id'])}
