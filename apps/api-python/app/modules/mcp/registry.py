from __future__ import annotations

from dataclasses import dataclass

from pydantic import BaseModel

from ..agent_runs.contracts import ConfigureRepositoryTool
from ..ui_map import contracts as ui
from . import contracts as c


@dataclass(frozen=True, slots=True)
class ToolDefinition:
    name: str
    description: str
    model: type[BaseModel]
    scope: str
    handler: str
    write: bool = False
    extra_scopes: tuple[str, ...] = ()


DEFINITIONS = (
    ToolDefinition(
        "get_document_revision",
        "Read a bounded text page from an authorized historical document revision.",
        c.DocumentRevisionInput,
        "documents:read",
        "revision",
    ),
    ToolDefinition(
        "get_feature_docs",
        "Read the FDS/TDS linked to an issue with their version and outline (headings with offsets and section sizes), the module/feature folders of its project with their FDS/TDS, and a warning when the issue has no FDS/TDS yet. Text only with includeContent=true, or one part with section=\"<heading>\"; otherwise read parts with get_document.",
        c.FeatureDocsInput,
        "documents:read",
        "feature_docs",
        extra_scopes=("issues:read",),
    ),
    ToolDefinition(
        "get_document_diff",
        "Compare an authorized historical document revision with another revision or the current document.",
        c.DocumentDiffInput,
        "documents:read",
        "diff",
    ),
    ToolDefinition(
        "get_bug_template",
        "Read standardized bug-report sections before creating a bug issue.",
        c.EmptyInput,
        "issues:read",
        "bug_template",
    ),
    ToolDefinition(
        "read_attachment_text",
        "Read a bounded page of text from an independently authorized attachment: UTF-8 text files up to 1 MiB, or the plain text of a DOCX, XLSX (one `## sheet` section per sheet, cells joined by ` | `, first 500 rows and 50 columns) or PDF (text layer only, `--- Page n ---` markers, first 300 pages) file up to 10 MiB. Images, formatting and scanned pages are not read; other binary documents are not decoded.",
        c.AttachmentInput,
        "issues:read",
        "attachment",
    ),
    ToolDefinition(
        "read_attachment_image",
        "Read an authorized PNG, JPEG, GIF or WebP attachment of at most 5 MiB as an image, such as a screenshot in a task description or comment. Take the id from attachment lists or from /attachments/<id>/preview links in descriptions and comments.",
        c.ImageAttachmentInput,
        "issues:read",
        "attachment_image",
    ),
    ToolDefinition(
        "get_project_repositories",
        "Read trusted project repository configuration for an external coding agent.",
        c.ProjectInput,
        "projects:read",
        "project_repositories",
    ),
    ToolDefinition(
        "configure_project_repository",
        "Add a repository to a project, or change one, with its name, credential-free HTTPS URL and base branch. Without repositoryId it adds the repository (an existing one with the same URL gets the new name and branch); with repositoryId (from get_project_repositories) it changes that repository. Test commands and instructions cannot be set here; a workspace owner or admin edits them in Settings. Needs a workspace owner or admin.",
        ConfigureRepositoryTool,
        "repositories:write",
        "configure_project_repository",
        True,
        extra_scopes=("projects:read",),
    ),
    ToolDefinition(
        "get_my_access",
        "Inspect this connection and its effective access limits.",
        c.EmptyInput,
        "context:read",
        "access",
    ),
    ToolDefinition(
        "list_workspaces",
        "Read the workspace authorized for this connection.",
        c.EmptyInput,
        "context:read",
        "workspaces",
    ),
    ToolDefinition(
        "list_teams",
        "List accessible teams with cursor pagination.",
        c.PageInput,
        "context:read",
        "teams",
    ),
    ToolDefinition(
        "list_projects",
        "List accessible projects with cursor pagination.",
        c.PageInput,
        "projects:read",
        "projects",
    ),
    ToolDefinition(
        "get_project",
        "Read a project in the authorized scope.",
        c.ProjectInput,
        "projects:read",
        "project",
    ),
    ToolDefinition(
        "search_issues",
        "Search tasks and bugs by project, label, sub project, milestone, state, assignee and dates. noProject=true returns only issues filed under no project (team-level work); a connection bound to projects never sees those.",
        c.SearchIssuesInput,
        "issues:read",
        "issues",
    ),
    ToolDefinition(
        "get_issue",
        "Read an issue by ID or workspace issue identifier, including one filed under no project (projectId is then null).",
        c.IssueInput,
        "issues:read",
        "issue",
    ),
    ToolDefinition(
        "list_issue_options",
        "Read valid team statuses, labels and assignees before writing; with projectId, also that project's sub projects and milestones.",
        c.IssueOptionsInput,
        "issues:read",
        "options",
    ),
    ToolDefinition(
        "get_issue_context",
        "Read an issue with independently authorized comments, documents, reviews and relations; an issue filed under no project returns projectId null.",
        c.IssueContextInput,
        "issues:read",
        "context",
    ),
    ToolDefinition(
        "list_comments",
        "Read issue comments with pagination.",
        c.IssuePageInput,
        "comments:read",
        "comments",
    ),
    ToolDefinition(
        "search_documents",
        "Search documents linked to an accessible project or issue.",
        c.SearchDocumentsInput,
        "documents:read",
        "documents",
    ),
    ToolDefinition(
        "get_document",
        "Read a document and its current version. For a long document call it with outline=true first (headings with line, offset and section length, no text), then read one part with section=\"<heading>\" or offset/limit. Without outline or section it returns the text from offset (default 20000 characters).",
        c.DocumentPartInput,
        "documents:read",
        "document",
    ),
    ToolDefinition(
        "list_document_revisions",
        "Read the latest 100 document revision summaries.",
        c.DocumentInput,
        "documents:read",
        "revisions",
    ),
    ToolDefinition(
        "list_activities",
        "Read authorized issue activity envelopes.",
        c.IssuePageInput,
        "activities:read",
        "activities",
    ),
    ToolDefinition(
        "list_issue_reviews",
        "Read linked source-control reviews without writing to the provider.",
        c.IssuePageInput,
        "reviews:read",
        "reviews",
    ),
    ToolDefinition(
        "create_issue",
        "Create an issue using valid team references (statusId defaults to the team's first Unstarted status); set dueDate (ask the requester when none is given) and, when known, startDate, targetDate and estimatedEffort in man-days. The result lists planningWarnings to fix. Retries require the same idempotency key.",
        c.CreateIssueTool,
        "issues:write",
        "create_issue",
        True,
        extra_scopes=("issues:read",),
    ),
    ToolDefinition(
        "update_issue",
        "Update issue fields with expectedVersion, including the plan: startDate, targetDate, dueDate, estimatedEffort and actualEffort (man-days). Set parentIssueId (id or identifier, null removes it) to move the issue under another issue; use transition_issue for status changes. The result lists planningWarnings to fix.",
        c.UpdateIssueTool,
        "issues:write",
        "update_issue",
        True,
        extra_scopes=("issues:read",),
    ),
    ToolDefinition(
        "reorder_sub_issues",
        "Set the order of a parent issue's sub-issues: issueId and expectedVersion are the parent's, orderedIssueIds lists every sub-issue (id or identifier) exactly once in the wanted order; read them with get_issue_context. A missing, extra or repeated id is rejected and nothing changes. The parent switches to manual sub-issue sorting if it used another sort.",
        c.ReorderSubIssuesTool,
        "issues:write",
        "reorder_sub_issues",
        True,
        extra_scopes=("issues:read",),
    ),
    ToolDefinition(
        "log_work",
        "Log hours you spent on an issue: workDate (YYYY-MM-DD, not in the future), hours (0.25 to 24 in steps of 0.25) and an optional note. The hours are recorded for the connection's user, and the issue's actualEffort becomes its total logged hours / 8 (man-days). Returns the issue's worklogs, totalHours and actualEffort.",
        c.LogWorkTool,
        "issues:write",
        "log_work",
        True,
        extra_scopes=("issues:read",),
    ),
    ToolDefinition(
        "create_attachment_upload",
        "Get a one-time URL, valid for 10 minutes, to attach a local file (screenshot, log, document; at most 10 MB) to an issue. Then run the returned curl command with the file path, for example curl -F \"file=@shot.png\" <uploadUrl>; the response is the new attachment. Use a new idempotency key for each file.",
        c.CreateAttachmentUploadTool,
        "issues:write",
        "create_attachment_upload",
        True,
        extra_scopes=("issues:read",),
    ),
    ToolDefinition(
        "delete_attachment",
        "Permanently delete an attachment (file and stored content) that you uploaded, or any attachment when the connection's user is a workspace owner or admin. It cannot be undone; take the id from get_issue_context attachments. Files on comments also need comments:write, on documents documents:write.",
        c.DeleteAttachmentTool,
        "issues:write",
        "delete_attachment",
        True,
        extra_scopes=("issues:read",),
    ),
    ToolDefinition(
        "transition_issue",
        "Change a valid team status and record a reason comment atomically.",
        c.TransitionIssueTool,
        "issues:transition",
        "transition_issue",
        True,
        ("issues:read", "comments:write"),
    ),
    ToolDefinition(
        "start_issue",
        "Start work on an issue in one step: post the plan comment, set startDate, targetDate, dueDate and estimatedEffort (man-days) and move it to In Progress (or another status by name). Nothing is written if any part fails. Returns the short issue, commentId and planningWarnings.",
        c.StartIssueTool,
        "issues:transition",
        "start_issue",
        True,
        ("issues:read", "issues:write", "comments:write"),
    ),
    ToolDefinition(
        "finish_issue",
        "Finish an issue in one step: post the result comment, set actualEffort (man-days) and move it to Technical Review (or another status by name). Nothing is written if any part fails. Returns the short issue, commentId and planningWarnings.",
        c.FinishIssueTool,
        "issues:transition",
        "finish_issue",
        True,
        ("issues:read", "issues:write", "comments:write"),
    ),
    ToolDefinition(
        "add_comment",
        "Add a comment to an authorized issue with retry deduplication. parentCommentId may be any comment of a thread; a reply to a reply joins its top-level comment.",
        c.AddCommentTool,
        "comments:write",
        "add_comment",
        True,
        extra_scopes=("issues:read", "comments:read"),
    ),
    ToolDefinition(
        "update_comment",
        "Update a comment owned by the author with version precondition.",
        c.UpdateCommentTool,
        "comments:write",
        "update_comment",
        True,
        extra_scopes=("issues:read", "comments:read"),
    ),
    ToolDefinition(
        "create_document",
        "Create a Markdown document, optionally linked to one project or one issue: send projectId or issueId. With both, the issue must belong to that project and the document is linked to the issue. Returns id, version, length and outline, not the content (includeContent=true adds it).",
        c.CreateDocumentTool,
        "documents:write",
        "create_document",
        True,
        extra_scopes=("documents:read",),
    ),
    ToolDefinition(
        "update_document",
        "Update a document's title, status, docType or content with version precondition and revision history. Prefer edits (exact oldText replaced by newText) over resending content. Returns id, version, length and outline, not the content (includeContent=true adds it).",
        c.UpdateDocumentTool,
        "documents:write",
        "update_document",
        True,
        extra_scopes=("documents:read",),
    ),
    ToolDefinition(
        "upsert_feature_doc",
        "Create or update the FDS or TDS of a module/feature in the issue's project document tree (missing folders are created), add a change-log row for the issue and link the document to it. Call get_feature_docs first; for an existing document send edits (exact oldText replaced by newText), otherwise the full content.",
        c.UpsertFeatureDocTool,
        "documents:write",
        "upsert_feature_doc",
        True,
        extra_scopes=("documents:read", "issues:read"),
    ),
    ToolDefinition(
        "link_document",
        "Link a document to an authorized project or issue: send projectId or issueId. With both, the issue must belong to that project and the link goes to the issue.",
        c.LinkDocumentTool,
        "documents:write",
        "link_document",
        True,
        extra_scopes=("documents:read",),
    ),
    ToolDefinition(
        "restore_document",
        "Restore historical content as a new revision without deleting history. Returns id, version, length and outline, not the content (includeContent=true adds it).",
        c.RestoreDocumentTool,
        "documents:write",
        "restore_document",
        True,
        extra_scopes=("documents:read",),
    ),
    ToolDefinition(
        "get_ui_canvas",
        "Read the UI Map canvas of a project repository (one canvas per repository from get_project_repositories): its screens with key, name, version, position, the keys they link to, and open task proposals. HTML is not included; read one screen with get_ui_screen.",
        ui.UiCanvasTool,
        "projects:read",
        "ui_canvas",
    ),
    ToolDefinition(
        "get_ui_screen",
        "Read one UI Map screen with its HTML: the current version, an older version, or a proposal (revisionId from get_ui_canvas or list_ui_screen_revisions).",
        ui.UiScreenTool,
        "projects:read",
        "ui_screen",
    ),
    ToolDefinition(
        "list_ui_screen_revisions",
        "List a UI Map screen's versions and open proposals, newest first, with the task, author and change summary of each; HTML is not included.",
        ui.UiScreenRevisionsTool,
        "projects:read",
        "ui_screen_revisions",
    ),
    ToolDefinition(
        "upsert_ui_screens",
        "Create or change up to 50 screens on a repository's UI Map canvas. With issueId (a task of the repository's project) each screen becomes that task's proposal: the canvas keeps its current version and the proposal is applied when the task is done; calling again for the same task replaces its proposal. Without issueId each screen becomes its next version at once; send expectedVersion (0 for a new screen) to refuse when someone changed it meanwhile (409 with currentVersion). Prototypes for a task always go with issueId. A screen is one self-contained HTML page (inline CSS/JS; scripts, styles and fonts only from cdn.jsdelivr.net, unpkg.com, cdnjs.cloudflare.com, cdn.tailwindcss.com or Google Fonts; no network calls, use mock data). Give each screen a stable `key`, usually its route such as /issues/[id]. An element with data-goto=\"<key>\" opens that screen in the UI Map player and is drawn as an arrow.",
        ui.UpsertUiScreensTool,
        "documents:write",
        "upsert_ui_screens",
        True,
        extra_scopes=("projects:read",),
    ),
    ToolDefinition(
        "discard_ui_proposal",
        "Withdraw a task's proposal for a UI Map screen; a screen that existed only through that proposal is removed with it.",
        ui.DiscardUiProposalTool,
        "documents:write",
        "discard_ui_proposal",
        True,
        extra_scopes=("projects:read",),
    ),
    ToolDefinition(
        "restore_ui_screen",
        "Make an older version of a UI Map screen its next version; history is kept.",
        ui.RestoreUiScreenTool,
        "documents:write",
        "restore_ui_screen",
        True,
        extra_scopes=("projects:read",),
    ),
    ToolDefinition(
        "delete_ui_screen",
        "Delete a UI Map screen with its whole history and proposals. Only when the screen no longer exists in the product; ask the user first.",
        ui.DeleteUiScreenTool,
        "documents:write",
        "delete_ui_screen",
        True,
        extra_scopes=("projects:read",),
    ),
)
TOOLS = {definition.name: definition for definition in DEFINITIONS}


def visible_tools(principal, writes_enabled: bool) -> list[ToolDefinition]:
    return [
        tool
        for tool in DEFINITIONS
        if {tool.scope, *tool.extra_scopes}.issubset(principal.scopes)
        and (writes_enabled or not tool.write)
    ]
