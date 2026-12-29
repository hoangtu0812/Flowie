from __future__ import annotations

from sqlalchemy import text

PROJECT_REPOSITORIES_SELECT_PROJECT_REPOSITORIES = text("""SELECT id,name,repository_url,base_branch
        FROM project_repositories WHERE project_id=:project AND workspace_id=:workspace ORDER BY name""")


# Every machine of the user that is not revoked; the active one, if any, comes first.
# VI: Mọi máy chưa thu hồi của user; máy active (nếu có) đứng đầu.
USER_MACHINES_SELECT_DEVELOPER_MACHINES = text("""SELECT * FROM developer_machines
        WHERE user_id=:user AND kind='AGENT' AND revoked_at IS NULL ORDER BY active_slot NULLS LAST, created_at""")


# The same row lock as `flow_teams` takes, so a task cannot go to a flow and to `flowie-agent` at once.
# VI: Cùng khoá dòng với `flow_teams`, nên một task không thể vừa giao cho quy trình vừa giao cho `flowie-agent`.
ISSUE_LOCK_SELECT_ISSUES = text("SELECT id FROM issues WHERE id=:issue FOR UPDATE")


FLOW_RUN_SELECT_FLOW_TEAM_RUNS = text("SELECT 1 FROM flow_team_runs WHERE issue_id=:issue AND open_slot IS NOT NULL")


JOBS_SELECT_AGENT_JOBS = text("""SELECT j.*,r.name AS repository_name,m.name AS machine_name
        FROM agent_jobs j JOIN project_repositories r ON r.id=j.repository_id
        LEFT JOIN developer_machines m ON m.id=j.machine_id
        WHERE j.issue_id=:issue AND j.workspace_id=:workspace ORDER BY j.created_at DESC LIMIT 20""")


JOB_SELECT_AGENT_JOBS = text("""SELECT j.*,i.assignee_id FROM agent_jobs j JOIN issues i ON i.id=j.issue_id
        WHERE j.id=:id AND j.workspace_id=:workspace FOR UPDATE OF j""")


# Leases that ran out, locked so two servers do not both requeue or fail one job.
# VI: Lease đã hết hạn, khoá lại để hai server không cùng đưa về hàng đợi hay đánh lỗi một job.
EXPIRED_SELECT_AGENT_JOBS = text("""SELECT id,workspace_id,issue_id,user_id,attempt FROM agent_jobs
        WHERE status IN ('LEASED','RUNNING') AND lease_expires_at<:now
        ORDER BY lease_expires_at LIMIT 50 FOR UPDATE SKIP LOCKED""")


# Queued jobs of tasks now assigned to this user, oldest first. The current assignee decides who
# runs a waiting job, so reassigning the task moves it to the new assignee's active machine.
# VI: Job đang chờ của các task hiện giao cho user này, cũ nhất trước. Assignee hiện tại quyết định
# VI: ai chạy job đang chờ, nên đổi người được giao sẽ chuyển job sang máy active của người mới.
CLAIMABLE_SELECT_AGENT_JOBS = text("""SELECT j.id,j.workspace_id,j.issue_id,j.kind,j.pr_url,j.request,r.repository_url,r.base_branch,
        r.name AS repository_name,i.identifier,i.title,u.name AS requester_name
        FROM agent_jobs j JOIN issues i ON i.id=j.issue_id JOIN project_repositories r ON r.id=j.repository_id
        JOIN users u ON u.id=j.requested_by_id
        WHERE j.status='QUEUED' AND i.assignee_id=:user AND i.archived_at IS NULL
        ORDER BY j.created_at LIMIT 20 FOR UPDATE OF j SKIP LOCKED""")


USER_SELECT_USERS = text("SELECT id,name,email FROM users WHERE id=:id")


MACHINE_BUSY_SELECT_AGENT_JOBS = text("SELECT 1 FROM agent_jobs WHERE machine_id=:machine AND busy_slot IS NOT NULL")


# The task as the agent's prompt sees it: description plus the latest comments, oldest first.
# VI: Task như prompt của agent thấy: mô tả và các comment gần nhất, cũ trước.
CONTEXT_SELECT_ISSUES = text("""SELECT i.description,p.name AS project_name FROM issues i
        LEFT JOIN projects p ON p.id=i.project_id WHERE i.id=:issue""")


CONTEXT_SELECT_COMMENTS = text("""SELECT * FROM (SELECT c.content,c.created_at,u.name AS author FROM comments c
        JOIN users u ON u.id=c.author_id WHERE c.issue_id=:issue AND c.deleted_at IS NULL
        ORDER BY c.created_at DESC LIMIT 20) latest ORDER BY created_at""")


# The job a machine reports on, only while that machine still holds it.
# VI: Job mà máy báo tiến độ, chỉ khi máy đó vẫn đang giữ nó.
HELD_SELECT_AGENT_JOBS = text("""SELECT j.*,i.team_id,i.identifier,s.category AS status_category FROM agent_jobs j
        JOIN issues i ON i.id=j.issue_id JOIN issue_statuses s ON s.id=i.status_id
        WHERE j.id=:id AND j.machine_id=:machine AND j.status IN ('LEASED','RUNNING') FOR UPDATE OF j""")


STATUSES_SELECT_ISSUE_STATUSES = text("""SELECT id,name,category FROM issue_statuses WHERE workspace_id=:workspace
        AND (team_id IS NULL OR team_id=:team) ORDER BY position,name""")


LATEST_SELECT_AGENT_JOBS = text("""SELECT j.*,r.name AS repository_name,m.name AS machine_name
        FROM agent_jobs j JOIN project_repositories r ON r.id=j.repository_id
        LEFT JOIN developer_machines m ON m.id=j.machine_id
        WHERE j.issue_id=:issue AND j.workspace_id=:workspace ORDER BY j.created_at DESC LIMIT 1""")


# Open pull requests of a task that AI can continue on: linked reviews still open, and pull requests
# earlier AI jobs opened unless Flowie already knows they were merged or closed.
# VI: Pull request đang mở của task mà AI có thể làm tiếp: review liên kết còn mở, và pull request do
# VI: job AI trước mở, trừ khi Flowie đã biết nó được merge hoặc đóng.
PULL_REQUESTS_SELECT_CODE_REVIEWS = text("""SELECT cr.remote_url AS url,cr.title FROM code_review_issue_links l
        JOIN code_reviews cr ON cr.id=l.code_review_id
        WHERE l.issue_id=:issue AND l.workspace_id=:workspace AND cr.state='OPEN'
        UNION
        SELECT j.pr_url AS url,NULL AS title FROM agent_jobs j
        WHERE j.issue_id=:issue AND j.workspace_id=:workspace AND j.status='SUCCEEDED' AND j.pr_url IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM code_reviews cr WHERE cr.workspace_id=:workspace AND cr.remote_url=j.pr_url
        AND cr.state<>'OPEN')""")
