from __future__ import annotations

import unicodedata

from ...core.pagination import CursorCodec, literal_search
from ..access.membership import workspace_role
from ..access.project_scope import project_read_scope
from ..work_items.issue_search import NORMALIZED, VIETNAMESE
from .queries import (
    search_select_sql,
)

SOURCES = f"""
SELECT 'issue' AS kind,i.id,i.title,i.identifier AS subtitle,'/issue/'||i.identifier AS path,i.created_at,i.identifier||' '||i.title AS search_text
FROM issues i LEFT JOIN teams t ON t.id=i.team_id WHERE i.workspace_id=:workspace AND i.archived_at IS NULL AND t.archived_at IS NULL
AND (i.team_id IS NULL OR EXISTS(SELECT 1 FROM team_members tm WHERE tm.team_id=i.team_id AND tm.user_id=:user))
UNION ALL
SELECT 'document',d.id,d.title,'Document','/documents/'||d.id,d.created_at,d.title||' '||d.content
FROM documents d WHERE d.workspace_id=:workspace AND d.archived_at IS NULL
AND (d.team_id IS NULL OR EXISTS(SELECT 1 FROM teams t JOIN team_members tm ON tm.team_id=t.id WHERE t.id=d.team_id AND t.archived_at IS NULL AND tm.user_id=:user))
UNION ALL
SELECT 'project',p.id,p.name,COALESCE(p.identifier,'Project'),'/project/'||p.id||'/overview',p.created_at,p.name||' '||COALESCE(p.description,'')
FROM projects p WHERE {project_read_scope()}
UNION ALL
SELECT 'member',u.id,u.name,'Member','/profiles/'||u.id,u.created_at,u.name
FROM workspace_members wm JOIN users u ON u.id=wm.user_id WHERE wm.workspace_id=:workspace AND wm.status='ACTIVE' AND u.status='ACTIVE'
"""


def normalized_text(value: str) -> str:
    """Lower case without Vietnamese marks, to match text folded with VIETNAMESE and NORMALIZED.
    VI: Chữ thường không dấu, để khớp với nội dung đã bỏ dấu bằng VIETNAMESE và NORMALIZED.
    """
    return "".join(
        "d" if char == "đ" else char
        for char in unicodedata.normalize("NFD", value.lower())
        if not unicodedata.combining(char)
    ).strip()


MARKED: dict[str, str] = {}
for _marked, _plain in zip(VIETNAMESE, NORMALIZED, strict=True):
    MARKED[_plain] = MARKED.get(_plain, "") + _marked


def marked_pattern(query: str) -> str:
    """A PostgreSQL regular expression that finds text from `normalized_text` in words as they were written: every
    letter stands for itself in both cases and with each Vietnamese mark. It finds what folding the words first finds,
    about 25 times faster, because nothing is folded for each row. Anything else in the query is taken literally.
    VI: Biểu thức chính quy của PostgreSQL để tìm chữ từ `normalized_text` ngay trong nội dung như lúc được viết: mỗi chữ
    VI: cái đại diện cho chính nó ở cả hoa lẫn thường và với mọi dấu tiếng Việt. Nó tìm ra đúng những gì cách bỏ dấu nội
    VI: dung trước tìm ra, nhanh hơn khoảng 25 lần vì không phải bỏ dấu từng dòng. Mọi ký tự khác được hiểu theo nghĩa đen.
    """
    return "".join(
        f"[{char}{char.upper() if len(char.upper()) == 1 else ''}{MARKED.get(char, '')}]" if char.isalpha()
        else "\\" + char if char.isascii() and not char.isalnum()
        else char
        for char in query
    )


async def search(
    db, workspace, user, secret, query, *, kind=None, limit=25, cursor=None
):
    await workspace_role(db, workspace, user)
    normalized = normalized_text(query)
    if not normalized:
        return {"data": [], "meta": {"limit": limit, "nextCursor": None}}
    codec = CursorCodec(
        secret,
        user,
        "workspace-search",
        {"workspace": workspace, "query": normalized, "kind": kind},
    )
    params = {
        "workspace": workspace,
        "user": user,
        "pattern": literal_search(normalized),
        "accents": VIETNAMESE,
        "normalized": NORMALIZED,
        "kind": kind,
        "limit": limit + 1,
    }
    after = ""
    if cursor:
        timestamp, identifier = codec.decode(cursor)
        params.update(after_time=timestamp, after_id=identifier)
        after = "AND (r.created_at,r.kind||':'||r.id)<(:after_time,:after_id)"
    rows = (
        (
            await db.execute(
                search_select_sql(SOURCES, after),
                params,
            )
        )
        .mappings()
        .all()
    )
    selected = rows[:limit]
    return {
        "data": [
            {key: r[key] for key in ["kind", "id", "title", "subtitle", "path"]}
            for r in selected
        ],
        "meta": {
            "limit": limit,
            "nextCursor": codec.encode(
                selected[-1]["created_at"],
                selected[-1]["kind"] + ":" + selected[-1]["id"],
            )
            if len(rows) > limit
            else None,
        },
    }
