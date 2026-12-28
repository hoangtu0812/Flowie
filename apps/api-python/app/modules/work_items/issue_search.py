from __future__ import annotations

import json
import unicodedata
from datetime import date

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.errors import ApiError
from ...core.pagination import CursorCodec, literal_search
from .issue_queries import _issue_rows
from .queries import (
    account_today_select_sql,
    search_page_select_sql,
    search_page_select_sql_2,
    search_page_select_sql_3,
    search_page_select_sql_4,
)

OPTION_COLUMNS = {
    "status": "i.status_id",
    "statusType": "lower(s.category::text)",
    "assignee": "COALESCE(i.assignee_id,'unassigned')",
    "project": "COALESCE(i.project_id,'')",
    "priority": "CASE WHEN i.priority='NONE' THEN 'no-priority' ELSE lower(i.priority::text) END",
    "issueType": "i.issue_type::text",
    "severity": "COALESCE(i.severity::text,'NONE')",
    "creator": "i.creator_id",
    "reporter": "COALESCE(i.reporter_id,i.creator_id)",
    "milestone": "COALESCE(i.milestone_id,'no-milestone')",
    "cycle": "COALESCE((SELECT cycle_id FROM issue_cycles ic WHERE ic.issue_id=i.id ORDER BY created_at,cycle_id LIMIT 1),'no-cycle')",
}
# Link tables filtered by "has any / all / none of these ids"; both key the label as label_id.
# VI: Bảng liên kết lọc theo "có bất kỳ / tất cả / không có id nào"; cả hai đặt khoá label là label_id.
MULTI_OPTION_TABLES = {"labels": "issue_labels", "subProjects": "issue_sub_project_labels"}
FINISHED = "(s.category::text IN ('COMPLETED','CANCELED'))"
# What the list can be split by, as the id of the group an issue is in. An issue is in the group of
# each of its sub projects, so that one gives a row per sub project.
# VI: Các cách chia nhóm của danh sách, dưới dạng id nhóm chứa issue. Issue thuộc nhóm của từng sub
# VI: project của nó, nên cách chia đó trả một dòng cho mỗi sub project.
GROUPS = {
    "none": "'all'",
    "subProject": "unnest(COALESCE((SELECT array_agg(isl.label_id) FROM issue_sub_project_labels isl WHERE isl.issue_id=i.id),ARRAY['no-sub-project']))",
    **{key: OPTION_COLUMNS[key] for key in ("status", "assignee", "priority", "project", "milestone")},
}


# Today and the first day of this week for the person asking, from their time settings; an account
# without a time zone uses Vietnam's.
# VI: Hôm nay và ngày đầu tuần này của người đang xem, theo cài đặt thời gian của họ; tài khoản chưa
# VI: đặt múi giờ thì dùng giờ Việt Nam.
def preference(key: str) -> str:
    return f"(SELECT p.preferences->>'{key}' FROM user_ui_preferences p WHERE p.user_id=:user)"


TODAY = f"(now() AT TIME ZONE COALESCE({preference('timezone')},'Asia/Ho_Chi_Minh'))::date"
WEEK = f"({TODAY}-(EXTRACT(DOW FROM {TODAY})::int-COALESCE({preference('weekStart')}::int,1)+7)%7)"
DUE = "i.due_date::date"
# A due date is overdue from the day after it, and only while the issue is not finished.
# VI: Quá hạn tính từ ngày sau hạn, và chỉ khi issue chưa xong.
DUE_PRESETS = {
    "overdue": f"({DUE}<{TODAY} AND NOT {FINISHED})",
    "today": f"{DUE}={TODAY}",
    "this-week": f"{DUE} BETWEEN {WEEK} AND {WEEK}+6",
    "none": f"{DUE} IS NULL",
}
# "from" and "to" are the chosen days, the same one for a single day.
# VI: "from" và "to" là các ngày đã chọn, trùng nhau khi chỉ chọn một ngày.
DUE_COMPARISONS = {
    "is": "BETWEEN {from} AND {to}",
    "is between": "BETWEEN {from} AND {to}",
    "is before": "<{from}",
    "is on or after": ">={from}",
    "is after": ">{to}",
    "is on or before": "<={to}",
}
NEGATED = {"is not": "is", "is not between": "is between"}
VIETNAMESE = "đàáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ"
NORMALIZED = "".join(
    "d" if char == "đ" else unicodedata.normalize("NFD", char)[0] for char in VIETNAMESE
)
VIETNAMESE += VIETNAMESE.upper()
NORMALIZED += NORMALIZED


async def account_today(db: AsyncSession, user_id: str) -> date:
    """The day it is for this account, the one the "Overdue" filter compares due dates with.

    Anything counting overdue issues for a signed-in person uses it, so every count matches the
    filter. Digests and dispatcher runs have no single reader and keep Vietnam's day (`hcm_today`).
    VI: Ngày hiện tại của tài khoản này, là ngày mà bộ lọc "Overdue" đem so với hạn. Mọi nơi đếm
    VI: issue quá hạn cho một người đang đăng nhập đều dùng nó để khớp với bộ lọc. Digest và lượt
    VI: chạy dispatcher không có một người đọc cụ thể nên giữ ngày Việt Nam (`hcm_today`).
    """
    return (
        await db.execute(account_today_select_sql(TODAY), {"user": user_id})
    ).scalar_one()


class IssueFilter(BaseModel):
    columnId: str = Field(max_length=30)
    type: str = Field(max_length=30)
    operator: str = Field(max_length=40)
    values: list[str] = Field(max_length=100)


def filter_sql(raw: str | None) -> tuple[list[str], dict]:
    clauses: list[str] = []
    params: dict = {}
    try:
        parsed = json.loads(raw) if raw else []
        if not isinstance(parsed, list) or len(parsed) > 20:
            raise ValueError
        filters = [IssueFilter.model_validate(item) for item in parsed]
    except (ValueError, ValidationError) as error:
        raise ApiError(400, "Invalid issue filters.", "Bad Request") from error
    for index, item in enumerate(filters):
        if not item.values:
            continue
        if any(len(value) > 100 for value in item.values):
            raise ApiError(400, "Filter values are too long.", "Bad Request")
        key = f"filter_{index}"
        params[key] = item.values
        if item.type == "option" and item.columnId == "due":
            if item.operator not in {"is", "is any of", "is not", "is none of"}:
                raise ApiError(400, "Unsupported issue filter operator.", "Bad Request")
            if set(item.values) - DUE_PRESETS.keys():
                raise ApiError(400, "Unsupported due date filter.", "Bad Request")
            del params[key]
            comparison = " OR ".join(DUE_PRESETS[value] for value in item.values)
            comparison = f"COALESCE({comparison},false)"
            if item.operator in {"is not", "is none of"}:
                comparison = f"NOT {comparison}"
            clauses.append(comparison)
        elif item.type == "date" and item.columnId == "dueDate":
            operator = NEGATED.get(item.operator, item.operator)
            try:
                days = [date.fromisoformat(value) for value in item.values]
            except ValueError as error:
                raise ApiError(400, "Invalid filter date.", "Bad Request") from error
            if operator not in DUE_COMPARISONS or len(days) > 2:
                raise ApiError(400, "Unsupported issue filter operator.", "Bad Request")
            del params[key]
            params[f"{key}_from"], params[f"{key}_to"] = min(days), max(days)
            comparison = DUE_COMPARISONS[operator].format(
                **{"from": f":{key}_from", "to": f":{key}_to"}
            )
            comparison = f"COALESCE({DUE} {comparison},false)"
            # As with the other filters, "is not" keeps issues without a due date.
            # VI: Như các bộ lọc khác, "is not" giữ cả issue không có hạn.
            clauses.append(f"NOT {comparison}" if operator != item.operator else comparison)
        elif item.type == "option" and item.columnId in OPTION_COLUMNS:
            if item.operator not in {"is", "is any of", "is not", "is none of"}:
                raise ApiError(400, "Unsupported issue filter operator.", "Bad Request")
            expression = OPTION_COLUMNS[item.columnId]
            comparison = f"({expression})=ANY(CAST(:{key} AS text[]))"
            if item.operator in {"is not", "is none of"}:
                comparison = f"NOT ({comparison})"
            # Every expression maps a missing value to a sentinel ('' for no
            # project), so "is not X" keeps issues without that field and
            # "project is not ['']" still means "has a project".
            # VI: Mọi biểu thức quy giá trị thiếu về giá trị đại diện ('' khi
            # không có dự án), nên "is not X" giữ task thiếu trường đó và
            # "project is not ['']" vẫn nghĩa là "có dự án".
            clauses.append(f"({comparison})")
        elif item.type == "multiOption" and item.columnId in MULTI_OPTION_TABLES:
            table = MULTI_OPTION_TABLES[item.columnId]
            count = f"(SELECT COUNT(DISTINCT il.label_id) FROM {table} il WHERE il.issue_id=i.id AND il.label_id=ANY(CAST(:{key} AS text[])))"
            comparisons = {
                "include": f"{count}>0",
                "include any of": f"{count}>0",
                "exclude": f"{count}=0",
                "exclude if any of": f"{count}=0",
                "include all of": f"{count}=cardinality(CAST(:{key} AS text[]))",
                "exclude if all": f"{count}<cardinality(CAST(:{key} AS text[]))",
            }
            if item.operator not in comparisons:
                raise ApiError(400, "Unsupported label filter operator.", "Bad Request")
            clauses.append(comparisons[item.operator])
        else:
            raise ApiError(400, "Unsupported issue filter.", "Bad Request")
    return clauses, params


def issue_scope(workspace: str, user: str, options: dict) -> tuple[str, dict]:
    filters, extra = filter_sql(options.get("filters"))
    clauses = [
        "i.workspace_id=:workspace",
        "i.archived_at IS NULL",
        "t.archived_at IS NULL",
        "(i.team_id IS NULL OR EXISTS(SELECT 1 FROM team_members tm WHERE tm.team_id=i.team_id AND tm.user_id=:user))",
        "EXISTS(SELECT 1 FROM workspace_members wm WHERE wm.workspace_id=i.workspace_id AND wm.user_id=:user AND wm.status='ACTIVE')",
    ]
    params = {"workspace": workspace, "user": user, **extra}
    for field, column in {
        "teamId": "team_id",
        "projectId": "project_id",
        "assigneeId": "assignee_id",
        "creatorId": "creator_id",
    }.items():
        if options.get(field):
            clauses.append(f"i.{column}=:{field}")
            params[field] = options[field]
    if options.get("noTeam"):
        clauses.append("i.team_id IS NULL")
    if options.get("noProject"):
        clauses.append("i.project_id IS NULL")
    if options.get("issueType"):
        clauses.append("i.issue_type::text=:issue_type")
        params["issue_type"] = options["issueType"]
    if options.get("cycleId"):
        clauses.append(
            "EXISTS(SELECT 1 FROM issue_cycles ic WHERE ic.issue_id=i.id AND ic.cycle_id=:cycle)"
        )
        params["cycle"] = options["cycleId"]
    if not options.get("includeSubIssues", True):
        clauses.append("i.parent_issue_id IS NULL")
    if options.get("categories"):
        categories = [
            value.upper() for value in options["categories"].split(",") if value
        ]
        if set(categories) - {
            "TRIAGE",
            "BACKLOG",
            "UNSTARTED",
            "STARTED",
            "COMPLETED",
            "CANCELED",
        }:
            raise ApiError(400, "Invalid workflow categories.", "Bad Request")
        clauses.append("s.category::text=ANY(CAST(:categories AS text[]))")
        params["categories"] = categories
    if options.get("finished") == "hide":
        clauses.append(f"NOT {FINISHED}")
    scope = options.get("scope")
    scopes = {
        "assigned": "i.assignee_id=:user",
        "created": "i.creator_id=:user",
        "subscribed": "EXISTS(SELECT 1 FROM issue_subscriptions sub WHERE sub.issue_id=i.id AND sub.user_id=:user)",
        "activity": "(i.assignee_id=:user OR i.creator_id=:user OR EXISTS(SELECT 1 FROM issue_subscriptions sub WHERE sub.issue_id=i.id AND sub.user_id=:user) OR EXISTS(SELECT 1 FROM activities a WHERE a.issue_id=i.id AND a.actor_id=:user))",
    }
    if scope:
        if scope not in scopes:
            raise ApiError(400, "Invalid personal issue scope.", "Bad Request")
        clauses.append(scopes[scope])
    if options.get("query"):
        query = "".join(
            char
            for char in unicodedata.normalize(
                "NFD", options["query"].lower().replace("đ", "d")
            )
            if not unicodedata.combining(char)
        )
        clauses.append(
            f"translate(lower(i.identifier || ' ' || i.title), '{VIETNAMESE}', '{NORMALIZED}') LIKE :query ESCAPE '\\'"
        )
        params["query"] = literal_search(query)
    clauses.extend(filters)
    sql = f"FROM issues i LEFT JOIN teams t ON t.id=i.team_id JOIN issue_statuses s ON s.id=i.status_id WHERE {' AND '.join(clauses)}"
    return sql, params


async def search_page(
    db: AsyncSession, workspace: str, user: str, secret: str, options: dict
) -> dict:
    sql, params = issue_scope(workspace, user, options)
    from .issue_sort import parse_sort, sorted_page

    sorts = parse_sort(options.get("sort"))
    manual = options.get("ordering") == "manual"
    if sorts and manual:
        raise ApiError(
            400, "Column sort cannot be combined with manual ordering.", "Bad Request"
        )
    status_totals = {
        status: count
        for status, count in (await db.execute(search_page_select_sql(sql), params))
    }
    total = sum(status_totals.values())
    # finished="last" puts completed and canceled issues after every open one, so they never take
    # an open issue's place on the first page.
    # VI: finished="last" xếp issue đã xong hoặc đã huỷ sau mọi issue chưa xong, để chúng không
    # VI: chiếm chỗ của issue chưa xong ở trang đầu.
    finished_last = options.get("finished") == "last"
    finished = FINISHED if finished_last else "false"
    # Only the web list asks for `finished` and `group`, and only it needs the totals of its groups.
    # Pages opened before `group` existed still read `statusTotals`.
    # VI: Chỉ danh sách trên web gửi `finished` và `group`, và chỉ nó cần tổng của từng nhóm. Các
    # VI: trang mở từ trước khi có `group` vẫn đọc `statusTotals`.
    totals: dict = {"statusTotals": status_totals} if options.get("finished") else {}
    if group := options.get("group"):
        sub_group = options.get("subGroup") or "none"
        counted = await db.execute(
            search_page_select_sql_4(sql, GROUPS[group], GROUPS[sub_group]), params
        )
        totals["groupTotals"] = [
            {"id": identifier, "subId": sub_id, "count": count}
            for identifier, sub_id, count in counted
            if sub_id is None or sub_group != "none"
        ]
    codec = CursorCodec(
        secret,
        f"{user}:{workspace}",
        "web_issues",
        {key: value for key, value in options.items() if key != "cursor"},
    )
    if sorts:
        page = await sorted_page(
            db, workspace, user, sql, params, sorts, codec, options, total, finished
        )
        page["meta"].update(totals)
        return page
    cursor_clause = ""
    if options.get("cursor"):
        if manual:
            from .manual_order import decode_rank_cursor

            marker, rank = decode_rank_cursor(codec, options["cursor"])
            identifier, _, after_finished = marker.partition(":")
            params.update(cursor_id=identifier, cursor_rank=rank)
            exists = (
                await db.execute(
                    search_page_select_sql_2(sql),
                    params,
                )
            ).scalar_one()
            if not exists:
                raise ApiError(
                    409,
                    "The order changed. Reload the list before loading more.",
                    "Conflict",
                )
            cursor_clause = "(i.manual_order,i.id)>(:cursor_rank,:cursor_id)"
        else:
            timestamp, marker = codec.decode(options["cursor"])
            identifier, _, after_finished = marker.partition(":")
            cursor_clause = "(i.created_at,i.id)<(:cursor_time,:cursor_id)"
            params.update(cursor_time=timestamp, cursor_id=identifier)
        # The cursor says whether the last row was already finished; until then every finished
        # issue is still ahead.
        # VI: Cursor cho biết dòng cuối đã thuộc phần đã xong chưa; nếu chưa thì mọi issue đã xong
        # VI: vẫn còn ở phía sau.
        if finished_last:
            cursor_clause = (
                f"({finished} AND {cursor_clause})"
                if after_finished
                else f"({finished} OR {cursor_clause})"
            )
        cursor_clause = f" AND {cursor_clause}"
    limit = options.get("limit", 100)
    rows = (
        (
            await db.execute(
                search_page_select_sql_3(sql, cursor_clause, manual, finished),
                {**params, "limit": limit + 1},
            )
        )
        .mappings()
        .all()
    )
    page = rows[:limit]
    from .manual_order import encode_rank_cursor

    next_cursor = None
    if len(rows) > limit:
        last = dict(page[-1])
        if last["finished"]:
            last["id"] += ":finished"
        next_cursor = (
            encode_rank_cursor(codec, last)
            if manual
            else codec.encode(last["created_at"], last["id"])
        )
    return {
        "data": await _issue_rows(db, [row["id"] for row in page], workspace, user),
        "meta": {
            "total": total,
            "limit": limit,
            "nextCursor": next_cursor,
            **totals,
        },
    }
