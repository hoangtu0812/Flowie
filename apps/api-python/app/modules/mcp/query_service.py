from __future__ import annotations

import asyncio
import base64
from datetime import UTC
from io import BytesIO
from typing import Any

from ...core.errors import ApiError
from ..attachments.tables import MAX_COLUMNS, MAX_ROWS, xlsx_sheets
from ..intake import mcp_tools as intake
from ..scm.providers.azure_devops import azure_pull_request_web_url
from ..ui_map import service as ui_map
from ..ui_map.checks import check_screens
from ..ui_map.guide import UI_MAP_GUIDE
from ..work_items.issue_search import account_today
from ..work_items.issue_secrets.blocks import redact_description
from .pagination import CursorCodec, literal_search
from .policy import AccessPolicy
from .queries import (
    AUTHORIZED_ATTACHMENT_SELECT_ATTACHMENTS,
    CONTEXT_SELECT_ATTACHMENTS,
    OPTIONS_SELECT_ISSUE_STATUSES,
    OPTIONS_SELECT_LABELS,
    OPTIONS_SELECT_PROJECT_MILESTONES,
    OPTIONS_SELECT_SUB_PROJECT_LABELS,
    OPTIONS_SELECT_USERS,
    PROJECT_REPOSITORIES_SELECT_PROJECT_REPOSITORIES,
    context_select_issue_relations_sql,
    context_select_issues_sql,
    issues_with_secrets_matching_sql,
    page_select_sql,
)

IMAGE_TYPES = frozenset({"image/png", "image/jpeg", "image/gif", "image/webp"})
IMAGE_LIMIT = 5 * 1048576
DOCUMENT_LIMIT = 10 * 1048576
# Pages read from one PDF. VI: Số trang tối đa đọc từ một file PDF.
PDF_MAX_PAGES = 300


def _docx_text(body: bytes) -> str:
    """Plain text of a DOCX file, paragraphs split by blank lines, images and formatting dropped.

    mammoth is the reader the DOCX preview and the planning agent already use.
    VI: Văn bản thuần của file DOCX, các đoạn cách nhau bằng dòng trống, bỏ hình ảnh và định
    VI: dạng. mammoth là bộ đọc mà trang xem trước DOCX và agent lập kế hoạch đang dùng.
    """
    import mammoth

    return mammoth.extract_raw_text(BytesIO(body)).value


def _xlsx_text(body: bytes) -> str:
    """Each sheet as a `## <name>` heading followed by its rows, cells joined by ` | `.

    The attachment table preview's reader is reused, so the same ZIP-bomb guard and the same
    row and column caps apply; a cut sheet ends with a note. Values are shown as stored (a
    date is its serial number) because number formats are not applied.
    VI: Mỗi sheet thành tiêu đề `## <tên>` rồi các dòng, các ô nối bằng ` | `. Dùng lại bộ đọc
    VI: của trang xem trước bảng, nên có cùng lớp chặn ZIP bomb và giới hạn dòng, cột; sheet bị
    VI: cắt có ghi chú ở cuối. Giá trị hiện như được lưu (ngày là số sê-ri) vì không áp định dạng số.
    """
    parts = []
    for name, rows, truncated in xlsx_sheets(body):
        lines = [f"## {name}", *(" | ".join(row) for row in rows)]
        if truncated:
            lines.append(f"(Only the first {MAX_ROWS} rows and {MAX_COLUMNS} columns are shown.)")
        parts.append("\n".join(lines))
    return "\n\n".join(parts)


def _pdf_text(body: bytes) -> str:
    """Text layer of a PDF, each page under a `--- Page n ---` line, at most PDF_MAX_PAGES pages.

    A password-protected PDF, or one with no text layer (a scanned document), is refused with
    415 instead of returning an empty page the agent could mistake for a blank file.
    shortcut: scanned PDFs are not OCR'd; add OCR if agents need to read scans.
    VI: Lớp văn bản của PDF, mỗi trang dưới dòng `--- Page n ---`, tối đa PDF_MAX_PAGES trang.
    VI: PDF có mật khẩu, hoặc không có lớp văn bản (bản scan), bị từ chối với mã 415 thay vì trả
    VI: trang rỗng mà agent có thể hiểu nhầm là file trống.
    VI: shortcut: PDF scan không được OCR; thêm OCR nếu agent cần đọc bản scan.
    """
    from pypdf import PdfReader

    reader = PdfReader(BytesIO(body))
    if reader.is_encrypted and not reader.decrypt(""):
        raise ApiError(415, "The PDF attachment is password-protected.", "Unsupported Media Type")
    pages = [page.extract_text() or "" for page in reader.pages[:PDF_MAX_PAGES]]
    if not any(page.strip() for page in pages):
        raise ApiError(
            415, "The PDF attachment has no text layer (it may be scanned).", "Unsupported Media Type"
        )
    text = "\n\n".join(f"--- Page {number} ---\n{page}" for number, page in enumerate(pages, 1))
    if len(reader.pages) > PDF_MAX_PAGES:
        text += f"\n\n(Only the first {PDF_MAX_PAGES} of {len(reader.pages)} pages are shown.)"
    return text


# Office and PDF formats read as text, keyed by suffix: (MIME type, label, reader).
# VI: Các định dạng Office và PDF được đọc thành văn bản, theo đuôi file: (MIME, nhãn, bộ đọc).
DOCUMENT_READERS = {
    "docx": ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "DOCX", _docx_text),
    "xlsx": ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "XLSX", _xlsx_text),
    "pdf": ("application/pdf", "PDF", _pdf_text),
}


class QueryService:
    def __init__(self, db, principal, settings):
        self.db, self.principal, self.settings = db, principal, settings
        self.policy = AccessPolicy(db, principal)

    async def page(
        self,
        tool: str,
        payload,
        sql: str,
        params: dict,
        *,
        time_field: str = "updatedAt",
    ) -> dict:
        filters = payload.model_dump(mode="json", exclude={"cursor", "limit"})
        codec = CursorCodec(
            self.settings.auth_jwt_secret, self.principal.connection_id, tool, filters
        )
        cursor_clause = ""
        if payload.cursor:
            timestamp, identifier = codec.decode(payload.cursor)
            cursor_clause = (
                f'AND (result."{time_field}",result.id)<(:cursor_time,:cursor_id)'
            )
            params.update(cursor_time=timestamp, cursor_id=identifier)
        rows = list(
            (
                await self.db.execute(
                    page_select_sql(sql, cursor_clause, time_field),
                    {**self.policy.params, **params, "limit": payload.limit + 1},
                )
            ).mappings()
        )
        more, items = (
            len(rows) > payload.limit,
            [dict(row) for row in rows[: payload.limit]],
        )
        next_cursor = (
            codec.encode(items[-1][time_field], items[-1]["id"]) if more else None
        )
        return {"items": items, "nextCursor": next_cursor, "truncated": more}

    async def ui_canvas(self, payload) -> dict:
        return await ui_map.canvas(self.policy, payload.repositoryId)

    async def ui_map_guide(self, payload) -> dict:
        return {"guide": UI_MAP_GUIDE}

    async def ui_render(self, payload) -> dict:
        return await ui_map.render(self.policy, self.settings, payload.screenId, version=payload.version,
                                   revision_id=payload.revisionId, device=payload.device, full_page=payload.fullPage)

    async def ui_comments(self, payload) -> dict:
        return {"items": await ui_map.comments(self.policy, payload.screenId, include_resolved=payload.includeResolved)}

    async def ui_flows(self, payload) -> dict:
        return {"items": await ui_map.flows(self.policy, payload.repositoryId)}

    async def ui_check(self, payload) -> dict:
        return await check_screens(self.policy, payload.repositoryId, payload.issueId)

    async def ui_kit(self, payload) -> dict:
        return await ui_map.kit(self.policy, payload.repositoryId)

    async def ui_screen(self, payload) -> dict:
        found = await ui_map.screen(self.policy, payload.screenId, version=payload.version, revision_id=payload.revisionId)
        if payload.view == "outline":
            found.pop("html")
        elif payload.view == "html":
            found.pop("outline")
        return found

    async def ui_screen_revisions(self, payload) -> dict:
        return {"items": await ui_map.revisions(self.policy, payload.screenId)}

    async def project_repositories(self, payload) -> dict:
        """Repositories configured for a project the connection may read.

        External coding agents read this to know where a project's code lives.
        VI: Các repository đã cấu hình cho một project mà kết nối được đọc.
        VI: Coding agent bên ngoài đọc mục này để biết mã của project nằm ở đâu.
        """
        await self.policy.project(payload.projectId)
        rows = (
            await self.db.execute(
                PROJECT_REPOSITORIES_SELECT_PROJECT_REPOSITORIES,
                {"workspace": self.principal.workspace_id, "project": payload.projectId},
            )
        ).mappings()
        return {"items": [dict(row) for row in rows]}

    async def bug_template(self, payload) -> dict:
        from ..work_items.bug_template import BUG_TEMPLATE

        return BUG_TEMPLATE

    async def _authorized_attachment(self, attachment_id: str):
        """Loads an attachment only after the connection may read the record it belongs to.

        VI: Chỉ tải tệp đính kèm sau khi connection có quyền đọc bản ghi chứa nó.
        """
        row = (
            (
                await self.db.execute(
                    AUTHORIZED_ATTACHMENT_SELECT_ATTACHMENTS,
                    {
                        "id": attachment_id,
                        "workspace": self.principal.workspace_id,
                    },
                )
            )
            .mappings()
            .first()
        )
        if not row:
            raise ApiError(404, "Attachment not found.", "Not Found")
        if row["entity_type"] == "issue":
            await self.policy.issue(row["entity_id"])
        elif row["entity_type"] == "comment":
            self.principal.require("comments:read")
            await self.policy.comment(row["entity_id"])
        elif row["entity_type"] == "document":
            self.principal.require("documents:read")
            await self.policy.document(row["entity_id"])
        elif row["entity_type"] == "project":
            self.principal.require("projects:read")
            await self.policy.project(row["entity_id"])
        elif row["entity_type"] == "intake-submission":
            await intake.authorize_file(self.policy, row["entity_id"])
        else:
            raise ApiError(
                415,
                "This attachment target is not supported.",
                "Unsupported Media Type",
            )
        return row

    async def intake_queue(self, payload) -> dict:
        return await intake.queue(self.policy, payload)

    async def intake_submission(self, payload) -> dict:
        return await intake.submission(self.policy, payload, self.settings)

    async def intake_related(self, payload) -> dict:
        return await intake.related(self.policy, payload)

    async def attachment(self, payload) -> dict:
        row = await self._authorized_attachment(payload.attachmentId)
        mime = row["mime_type"].split(";", 1)[0].lower()
        suffix = row["filename"].rsplit(".", 1)[-1].lower()
        document = next(
            (reader for key, reader in DOCUMENT_READERS.items() if mime == reader[0] or suffix == key),
            None,
        )
        if document:
            content = await self._document_text(row, *document[1:])
        elif not (
            mime.startswith("text/")
            or mime == "application/json"
            or (
                mime == "application/octet-stream"
                and suffix in {"txt", "log", "md", "csv", "json"}
            )
        ):
            raise ApiError(
                415,
                "Only UTF-8 text, DOCX, XLSX and PDF attachments are supported.",
                "Unsupported Media Type",
            )
        else:
            body = await self._attachment_body(row, 1048576, "Text attachments must be at most 1 MiB.")
            try:
                content = body.decode("utf-8-sig")
            except UnicodeDecodeError as error:
                raise ApiError(
                    415, "The attachment is not UTF-8 text.", "Unsupported Media Type"
                ) from error
        end = payload.offset + payload.limit
        return {
            "attachmentId": row["id"],
            "filename": row["filename"],
            "text": content[payload.offset : end],
            "nextOffset": end if end < len(content) else None,
            "truncated": end < len(content),
        }

    async def _attachment_body(self, row, limit: int, message: str) -> bytes:
        """Downloads an attachment after checking its stored size, then checks the real size.

        The stored size is checked first so an oversized file is never fetched; the downloaded
        length is checked again because the stored size comes from the uploader.
        VI: Tải file đính kèm sau khi kiểm tra kích thước đã lưu, rồi kiểm tra lại kích thước
        VI: thật. Kiểm tra kích thước đã lưu trước để không tải file quá lớn; kiểm tra lại số
        VI: byte tải về vì kích thước đã lưu do người tải lên khai báo.
        """
        from ...storage.minio import MinioStorage

        if row["size"] > limit:
            raise ApiError(413, message, "Payload Too Large")
        body = await MinioStorage(self.settings).get(row["object_key"])
        if len(body) > limit:
            raise ApiError(413, message, "Payload Too Large")
        return body

    async def _document_text(self, row, label: str, reader) -> str:
        """Text of a DOCX, XLSX or PDF attachment of at most 10 MiB, extracted off the event loop.

        Parsing runs in a worker thread because a large document takes seconds of CPU and would
        otherwise stall every other request. A file the reader cannot parse is refused with 415.
        VI: Văn bản của file DOCX, XLSX hoặc PDF tối đa 10 MiB, trích xuất ngoài event loop. Việc
        VI: phân tích chạy ở thread riêng vì tài liệu lớn tốn vài giây CPU và sẽ chặn mọi request
        VI: khác. File bộ đọc không phân tích được bị từ chối với mã 415.
        """
        body = await self._attachment_body(row, DOCUMENT_LIMIT, f"{label} attachments must be at most 10 MiB.")
        try:
            return await asyncio.to_thread(reader, body)
        except ApiError:
            raise
        except Exception as error:  # The readers raise ZIP, XML, PDF and their own errors for a bad file.
            raise ApiError(
                415, f"The {label} attachment could not be read.", "Unsupported Media Type"
            ) from error

    async def attachment_image(self, payload) -> dict:
        """Returns an image attachment as base64 so the transport can send it as MCP image content.

        Only formats that vision models accept are served, and the 5 MiB cap is checked on the
        stored size and again on the downloaded bytes, matching the text reader's two checks.
        VI: Trả ảnh đính kèm dạng base64 để transport gửi thành nội dung ảnh MCP. Chỉ phục vụ
        VI: định dạng mà model thị giác nhận, và giới hạn 5 MiB được kiểm tra trên kích thước
        VI: đã lưu lẫn số byte tải về, giống hai lần kiểm tra của bộ đọc text.
        """
        from ...storage.minio import MinioStorage

        row = await self._authorized_attachment(payload.attachmentId)
        mime = row["mime_type"].split(";", 1)[0].lower()
        if mime not in IMAGE_TYPES:
            raise ApiError(
                415,
                "Only PNG, JPEG, GIF and WebP image attachments are supported.",
                "Unsupported Media Type",
            )
        if row["size"] > IMAGE_LIMIT:
            raise ApiError(413, "Image attachments must be at most 5 MiB.", "Payload Too Large")
        body = await MinioStorage(self.settings).get(row["object_key"])
        if len(body) > IMAGE_LIMIT:
            raise ApiError(413, "Image attachments must be at most 5 MiB.", "Payload Too Large")
        return {
            "attachmentId": row["id"],
            "filename": row["filename"],
            "mimeType": mime,
            "size": len(body),
            "imageBase64": base64.b64encode(body).decode("ascii"),
        }

    async def projects(self, payload) -> dict:
        return await self.page(
            "list_projects",
            payload,
            f"""SELECT p.id,p.name,p.identifier,p.description,
            p.team_id AS "teamId",p.status,p.updated_at AS "updatedAt"
            FROM projects p WHERE {self.policy.project_read_clause()}""",
            {},
        )

    async def teams(self, payload) -> dict:
        return await self.page(
            "list_teams",
            payload,
            f"""SELECT t.id,t.name,t.identifier,t.updated_at AS "updatedAt"
            FROM teams t WHERE t.workspace_id=:workspace AND t.archived_at IS NULL
            AND {self.policy.team_clause("t.id")}
            AND (:all_projects OR EXISTS(SELECT 1 FROM projects p WHERE p.team_id=t.id
                AND p.workspace_id=:workspace AND p.archived_at IS NULL AND {self.policy.project_clause("p.id")}))""",
            {},
        )

    async def issues(self, payload) -> dict:
        params, filters = {}, []
        for field, column in {
            "issueType": "issue_type",
            "severity": "severity",
            "projectId": "project_id",
            "teamId": "team_id",
            "statusId": "status_id",
            "assigneeId": "assignee_id",
            "priority": "priority",
        }.items():
            value = getattr(payload, field)
            if value is not None:
                filters.append(f"i.{column}=:filter_{field}")
                params[f"filter_{field}"] = value
        if payload.category:
            filters.append("s.category=:category")
            params["category"] = payload.category
        if payload.labelId:
            filters.append(
                "EXISTS(SELECT 1 FROM issue_labels il WHERE il.issue_id=i.id AND il.label_id=:label)"
            )
            params["label"] = payload.labelId
        if payload.subProjectLabelId:
            filters.append(
                "EXISTS(SELECT 1 FROM issue_sub_project_labels isl WHERE isl.issue_id=i.id AND isl.label_id=:sub_project)"
            )
            params["sub_project"] = payload.subProjectLabelId
        if payload.noProject:
            filters.append("i.project_id IS NULL")
        if payload.parentIssueId:
            filters.append("i.parent_issue_id=:parent")
            params["parent"] = (await self.policy.issue(payload.parentIssueId))["id"]
        if payload.hasParent is not None:
            filters.append(f"parent.id IS {'NOT ' if payload.hasParent else ''}NULL")
        if payload.milestoneId:
            filters.append("i.milestone_id=:milestone")
            params["milestone"] = payload.milestoneId
        if payload.query:
            # Search never matches secret bodies, so a query cannot confirm hidden text by
            # probing. Descriptions holding a secret are few: they are compared after the same
            # redaction every read uses, not with a second SQL version of its rules.
            # VI: Tìm kiếm không bao giờ khớp thân bí mật, nên truy vấn không thể dò ra văn bản
            # VI: đang ẩn. Mô tả có bí mật rất ít: chúng được so sau khi che bằng đúng hàm mà mọi
            # VI: đường đọc dùng, thay vì một bản SQL thứ hai của quy tắc đó.
            filters.append(
                "(i.title ILIKE :query ESCAPE '\\' OR i.identifier ILIKE :query ESCAPE '\\'"
                " OR (i.description ILIKE :query ESCAPE '\\'"
                " AND i.description NOT LIKE '%flowie-secret%') OR i.id=ANY(:secret_matches))"
            )
            candidates = await self.db.execute(
                issues_with_secrets_matching_sql(self.policy),
                {**self.policy.params, "query": literal_search(payload.query)},
            )
            needle = payload.query.lower()
            params["secret_matches"] = [
                row["id"]
                for row in candidates.mappings()
                if needle in (redact_description(row["description"], False) or "").lower()
            ]
            params["query"] = literal_search(payload.query)
        for field, operator in [("updatedAfter", ">="), ("updatedBefore", "<=")]:
            value = getattr(payload, field)
            if value:
                filters.append(f"i.updated_at {operator} :{field}")
                params[field] = (
                    value.astimezone(UTC).replace(tzinfo=None)
                    if value.tzinfo
                    else value
                )
        if payload.overdue:
            # Due dates are calendar days stored at midnight: an issue due today is not overdue yet,
            # so the date is compared with the account's today, as the web filter does.
            # VI: Hạn là ngày lịch lưu lúc nửa đêm: issue hạn hôm nay chưa quá hạn, nên ngày được so
            # VI: với hôm nay của tài khoản, giống bộ lọc trên web.
            filters.append(
                "i.due_date::date<:today AND s.category NOT IN ('COMPLETED','CANCELED')"
            )
            params["today"] = await account_today(self.db, self.principal.user["id"])
        suffix = " AND " + " AND ".join(filters) if filters else ""
        # The parent is joined through the same access clause: one this connection cannot see
        # reads as no parent, here and in hasParent, so its existence is not disclosed.
        # VI: Issue cha được nối qua cùng điều kiện quyền: cha mà kết nối không thấy được coi như
        # VI: không có, cả ở đây và trong hasParent, nên không lộ việc nó tồn tại.
        return await self.page(
            "search_issues",
            payload,
            f"""SELECT i.id,i.identifier,i.title,i.priority,i.issue_type AS "issueType",i.severity,
            i.project_id AS "projectId",i.team_id AS "teamId",i.assignee_id AS "assigneeId",
            i.status_id AS "statusId",s.name AS "statusName",s.category,i.version,
            i.start_date AS "startDate",i.target_date AS "targetDate",
            i.due_date AS "dueDate",i.updated_at AS "updatedAt",
            parent.id AS "parentIssueId",parent.identifier AS "parentIdentifier",
            (SELECT COUNT(*) FROM issues child WHERE child.parent_issue_id=i.id
                AND {self.policy.issue_clause("child")}) AS "subIssueCount",
            (SELECT COALESCE(json_agg(json_build_object('id',l.id,'name',l.name) ORDER BY lower(l.name)),'[]'::json)
                FROM issue_sub_project_labels isl JOIN sub_project_labels l ON l.id=isl.label_id
                WHERE isl.issue_id=i.id) AS "subProjectLabels",
            (SELECT COALESCE(json_agg(json_build_object('id',l.id,'name',l.name) ORDER BY lower(l.name)),'[]'::json)
                FROM issue_labels il JOIN labels l ON l.id=il.label_id
                WHERE il.issue_id=i.id) AS "labels",
            (SELECT json_build_object('id',m.id,'title',m.title) FROM project_milestones m
                WHERE m.id=i.milestone_id) AS "milestone"
            FROM issues i JOIN issue_statuses s ON s.id=i.status_id
            LEFT JOIN issues parent ON parent.id=i.parent_issue_id AND {self.policy.issue_clause("parent")}
            WHERE {self.policy.issue_clause()}{suffix}""",
            params,
        )

    async def comments(self, payload) -> dict:
        issue = await self.policy.issue(payload.issueId)
        return await self.page(
            "list_comments",
            payload,
            """SELECT c.id,c.issue_id AS "issueId",c.author_id AS "authorId",
            c.content,c.version,c.parent_comment_id AS "parentCommentId",c.mention_ids AS "mentionIds",c.created_at AS "createdAt",c.updated_at AS "updatedAt"
            FROM comments c WHERE c.issue_id=:issue AND c.deleted_at IS NULL""",
            {"issue": issue["id"]},
            time_field="createdAt",
        )

    async def documents(self, payload) -> dict:
        filters, params = [], {}
        if payload.projectId:
            await self.policy.project(payload.projectId)
            filters.append(
                "EXISTS(SELECT 1 FROM document_links dl LEFT JOIN issues li ON li.id=dl.issue_id WHERE dl.document_id=d.id AND COALESCE(dl.project_id,li.project_id)=:project)"
            )
            params["project"] = payload.projectId
        if payload.issueId:
            issue = await self.policy.issue(payload.issueId)
            filters.append(
                "EXISTS(SELECT 1 FROM document_links dl WHERE dl.document_id=d.id AND dl.issue_id=:issue)"
            )
            params["issue"] = issue["id"]
        if payload.teamId:
            await self.policy.team(payload.teamId)
            filters.append("d.team_id=:team")
            params["team"] = payload.teamId
        if payload.query:
            filters.append(
                "(d.title ILIKE :query ESCAPE '\\' OR d.content ILIKE :query ESCAPE '\\')"
            )
            params["query"] = literal_search(payload.query)
        suffix = " AND " + " AND ".join(filters) if filters else ""
        return await self.page(
            "search_documents",
            payload,
            f"""SELECT d.id,d.title,d.team_id AS "teamId",
            d.folder_id AS "folderId",d.version,left(d.content,400) AS excerpt,d.updated_at AS "updatedAt"
            FROM documents d WHERE {self.policy.document_clause()}{suffix}""",
            params,
        )

    async def activities(self, payload) -> dict:
        issue = await self.policy.issue(payload.issueId)
        # Activity payloads can contain names of formerly linked objects; return a scoped envelope only.
        return await self.page(
            "list_activities",
            payload,
            """SELECT a.id,a.type,a.actor_id AS "actorId",
            a.issue_id AS "issueId",a.created_at AS "createdAt" FROM activities a
            WHERE a.workspace_id=:workspace AND a.issue_id=:issue""",
            {"issue": issue["id"]},
            time_field="createdAt",
        )

    async def reviews(self, payload) -> dict:
        issue = await self.policy.issue(payload.issueId)
        result = await self.page(
            "list_issue_reviews",
            payload,
            f"""SELECT r.id,r.title,r.state,r.remote_url AS url,
            r.updated_at AS "updatedAt" FROM code_reviews r
            JOIN code_review_issue_links l ON l.code_review_id=r.id JOIN scm_repositories repo ON repo.id=r.repository_id
            WHERE l.issue_id=:issue AND r.workspace_id=:workspace AND repo.enabled=true
            AND repo.team_id=:team AND {self.policy.team_clause("repo.team_id")}""",
            {"issue": issue["id"], "team": issue["team_id"]},
        )
        # Azure reviews synced before the web URL fix stored the REST address.
        # VI: Review Azure đồng bộ trước khi sửa URL web đã lưu địa chỉ REST.
        for item in result["items"]:
            item["url"] = azure_pull_request_web_url(item["url"] or "")
        return result

    async def project(self, payload) -> dict:
        row = await self.policy.project(payload.projectId)
        return {
            key: row[key]
            for key in (
                "id",
                "name",
                "identifier",
                "description",
                "status",
                "team_id",
                "start_date",
                "target_date",
                "updated_at",
            )
        }

    async def issue(self, payload) -> dict:
        row = await self.policy.issue(payload.issueId)
        from ..work_items.issue_queries import issue_row

        result = await issue_row(
            self.db, row["id"], self.principal.workspace_id, self.principal.user["id"]
        )
        # Related identifiers are resolved independently by get_issue_context; the parent is named
        # only when this connection may read it.
        # VI: Các định danh liên quan được get_issue_context phân giải riêng; issue cha chỉ được nêu
        # VI: khi kết nối này được phép đọc.
        result.pop("parent", None)
        result.pop("duplicateOfId", None)
        parent = None
        if row["parent_issue_id"]:
            try:
                parent = await self.policy.issue(row["parent_issue_id"])
            except ApiError:
                pass
        result["parentIssueId"] = parent["id"] if parent else None
        result["parentIdentifier"] = parent["identifier"] if parent else None
        return result

    async def document(self, payload) -> dict:
        """A document page: the whole text from offset (the default, unchanged for older
        agents), only its outline (`outline`), or one heading's part (`section`) where
        offset/limit and nextOffset count inside that part. `length` is the full text's size.
        VI: Một trang tài liệu: toàn văn từ offset (mặc định, giữ nguyên cho agent cũ), chỉ mục
        VI: lục (`outline`), hoặc phần của một heading (`section`) với offset/limit và nextOffset
        VI: tính trong phần đó. `length` là độ dài toàn văn.
        """
        from .outline import find_section, outline

        row = await self.policy.document(payload.documentId)
        text, part = row["content"], None
        result: dict = {"id": row["id"], "title": row["title"]}
        if payload.outline:
            result["outline"] = outline(text)
        else:
            if payload.section:
                part = find_section(text, payload.section)
                text = text[part["offset"] : part["offset"] + part["length"]]
            end = payload.offset + payload.limit
            result |= {
                "content": text[payload.offset : end],
                "nextOffset": end if end < len(text) else None,
                "truncated": end < len(text),
            }
            if part:
                result["section"] = part
        return result | {
            "length": len(row["content"]),
            "version": row["version"],
            "teamId": row["team_id"],
            "folderId": row["folder_id"],
            "docType": row["doc_type"],
            "status": row["status"],
            "updatedAt": row["updated_at"],
            "review": await self._review(row["id"]),
        }

    async def _review(self, document_id: str) -> dict:
        """Who approves the document and each reviewer's decision, so an agent can report who
        the document waits for; agents never assign, decide or approve.
        VI: Ai duyệt cuối tài liệu và quyết định của từng reviewer, để agent báo được tài liệu đang
        VI: chờ ai; agent không bao giờ phân công, quyết định hay duyệt.
        """
        from ..work_items.document_review import review_state

        state = await review_state(
            self.db, self.principal.workspace_id, document_id, self.principal.user["id"]
        )
        return {
            "approvers": [person["name"] for person in state["approvers"]],
            "reviewers": [
                {"name": row["name"], "decision": row["decision"], "note": row["note"]}
                for row in state["reviewers"]
            ],
        }

    async def _project_titles(self, project_id: str) -> dict:
        """Titles of the project's documents without excerpts, for an agent looking for one.
        VI: Tiêu đề tài liệu của dự án, không kèm đoạn trích, cho agent đang tìm một tài liệu.
        """
        from .contracts import SearchDocumentsInput

        page = await self.documents(SearchDocumentsInput(projectId=project_id, limit=25))
        return {
            "items": [
                {key: item.get(key) for key in ("id", "title", "folderId", "updatedAt")}
                for item in page.get("items", [])
            ],
            "truncated": page.get("truncated", False),
        }

    async def feature_docs(self, payload) -> dict:
        from .feature_docs import read_feature_docs

        return await read_feature_docs(
            self.db, self.policy, payload.issueId, payload.includeContent, payload.section
        )

    async def revisions(self, payload) -> dict:
        from ..work_items.document_history import list_revisions
        await self.policy.document(payload.documentId)
        return await list_revisions(self.db, payload.documentId)

    async def revision_row(self, document_id: str, version: int) -> dict:
        from ..work_items.document_history import revision_row
        return await revision_row(self.db, document_id, version)

    async def revision(self, payload) -> dict:
        await self.policy.document(payload.documentId)
        row = await self.revision_row(payload.documentId, payload.revisionVersion)
        end = payload.offset + payload.limit
        return {
            "documentId": payload.documentId,
            "version": row["version"],
            "title": row["title"],
            "content": row["content"][payload.offset : end],
            "nextOffset": end if end < len(row["content"]) else None,
        }

    async def diff(self, payload) -> dict:
        from ..work_items.document_history import revision_diff
        current = await self.policy.document(payload.documentId)
        before = await self.revision_row(payload.documentId, payload.fromVersion)
        after = await self.revision_row(payload.documentId, payload.toVersion) if payload.toVersion else current
        return await revision_diff(before, after, payload.maxLines)

    async def options(self, payload) -> dict:
        await self.policy.team(payload.teamId)
        params = {**self.policy.params, "team": payload.teamId}
        statuses = (
            await self.db.execute(
                OPTIONS_SELECT_ISSUE_STATUSES,
                params,
            )
        ).mappings()
        labels = (
            await self.db.execute(
                OPTIONS_SELECT_LABELS,
                params,
            )
        ).mappings()
        members = (
            await self.db.execute(
                OPTIONS_SELECT_USERS,
                params,
            )
        ).mappings()
        result = {
            "statuses": [dict(r) for r in statuses],
            "labels": [dict(r) for r in labels],
            "members": [dict(r) for r in members],
            "limitPerSection": 100,
        }
        if payload.projectId:
            # The project is checked against the caller's scope like every other project read.
            # VI: Dự án được kiểm theo phạm vi của người gọi như mọi lần đọc dự án khác.
            project = await self.policy.project(payload.projectId)
            sub_projects = (
                await self.db.execute(
                    OPTIONS_SELECT_SUB_PROJECT_LABELS, {"project": project["id"]}
                )
            ).mappings()
            result["subProjectLabels"] = [dict(r) for r in sub_projects]
            milestones = (
                await self.db.execute(
                    OPTIONS_SELECT_PROJECT_MILESTONES, {"project": project["id"]}
                )
            ).mappings()
            result["milestones"] = [dict(r) for r in milestones]
        return result

    async def context(self, payload) -> dict:
        from .contracts import IssuePageInput, SearchDocumentsInput

        issue = await self.policy.issue(payload.issueId)
        params = IssuePageInput(issueId=issue["id"], limit=payload.limit)
        comments: dict[str, Any] = (
            await self.comments(params)
            if "comments:read" in self.principal.scopes
            else {"unavailable": True}
        )
        for comment in comments.get("items", []):
            if len(comment["content"]) > 2000:
                comment["content"] = comment["content"][:2000]
                comment["contentTruncated"] = True
        attachments = list(
            (
                await self.db.execute(
                    CONTEXT_SELECT_ATTACHMENTS,
                    {
                        **self.policy.params,
                        "issue": issue["id"],
                        "limit": payload.limit + 1,
                    },
                )
            ).mappings()
        )
        children = list(
            (
                await self.db.execute(
                    context_select_issues_sql(self),
                    {
                        **self.policy.params,
                        "issue": issue["id"],
                        "limit": payload.subIssueLimit + 1,
                    },
                )
            ).mappings()
        )
        relations = (
            await self.db.execute(
                context_select_issue_relations_sql(self),
                {**self.policy.params, "id": issue["id"]},
            )
        ).mappings()
        related = [dict(row) for row in relations]
        from .planning import planning_summary

        detail = await self.issue(payload)
        today = await account_today(self.db, self.principal.user["id"])
        return {
            "issue": detail,
            "planning": planning_summary(detail, today.isoformat()),
            **(
                {"projectDocuments": await self._project_titles(issue["project_id"])}
                if payload.includeProjectDocuments
                and issue["project_id"]
                and "documents:read" in self.principal.scopes
                else {}
            ),
            "comments": comments,
            "attachments": {
                "items": [dict(row) for row in attachments[: payload.limit]],
                "truncated": len(attachments) > payload.limit,
            },
            "subIssues": {
                "items": [dict(row) for row in children[: payload.subIssueLimit]],
                "truncated": len(children) > payload.subIssueLimit,
            },
            "documents": await self.documents(
                SearchDocumentsInput(issueId=issue["id"], limit=25)
            )
            if "documents:read" in self.principal.scopes
            else {"unavailable": True},
            "reviews": await self.reviews(params)
            if "reviews:read" in self.principal.scopes
            else {"unavailable": True},
            "relations": {"items": related[:25], "truncated": len(related) > 25},
            **(
                {"intake": found}
                if "intake:read" in self.principal.scopes
                and (found := await intake.of_issue(self.policy, issue["id"]))
                else {}
            ),
        }
