from __future__ import annotations

from sqlalchemy import text

from ..access.project_scope import project_read_scope
from ..access.team_scope import workspace_team_scope

PROJECT_SELECT_PROJECTS = text(f"""SELECT p.id,p.name,p.team_id,p.lead_id,p.workspace_id FROM projects p
        WHERE p.id=:project AND {project_read_scope("p")}""")


PROJECT_WORKSPACE_SELECT_PROJECTS = text("SELECT workspace_id FROM projects WHERE id=:project")


# `gone`: the computer was revoked or its owner left, so it will never report again.
# VI: `gone`: máy đã bị thu hồi hoặc chủ máy không còn hoạt động, nên nó sẽ không bao giờ báo lại.
TEAM_SELECT_FLOW_TEAMS = text("""SELECT t.*,m.name AS machine_name,m.last_seen_at,m.user_id AS owner_id,u.name AS owner_name,
        (m.revoked_at IS NOT NULL OR u.status<>'ACTIVE') AS gone
        FROM flow_teams t LEFT JOIN developer_machines m ON m.id=t.machine_id LEFT JOIN users u ON u.id=m.user_id
        WHERE t.project_id=:project""")


TEAM_LOCK_SELECT_FLOW_TEAMS = text("SELECT machine_id FROM flow_teams WHERE project_id=:project FOR UPDATE")


MEMBERS_SELECT_FLOW_TEAM_MEMBERS = text("""SELECT fm.project_id,fm.user_id,fm.agreed_at,u.name FROM flow_team_members fm
        JOIN users u ON u.id=fm.user_id WHERE fm.project_id = ANY(:projects) ORDER BY fm.created_at,u.name""")


# People who can open the project now: the only ones a lead may add. VI: Những người đang mở được dự án: chỉ họ mới thêm được vào danh sách.
PEOPLE_SELECT_WORKSPACE_MEMBERS = text("""SELECT wm.user_id FROM workspace_members wm JOIN users u ON u.id=wm.user_id
        JOIN projects p ON p.id=:project AND p.workspace_id=wm.workspace_id
        WHERE wm.user_id = ANY(:people) AND wm.status='ACTIVE' AND u.status='ACTIVE'
        AND (p.team_id IS NULL OR EXISTS(SELECT 1 FROM team_members tm WHERE tm.team_id=p.team_id AND tm.user_id=wm.user_id))""")


ISSUE_LOCK_SELECT_ISSUES = text("""SELECT id,title,description FROM issues WHERE id=:issue FOR UPDATE""")


OPEN_JOB_SELECT_AGENT_JOBS = text("SELECT 1 FROM agent_jobs WHERE issue_id=:issue AND open_slot IS NOT NULL")


OPEN_RUN_SELECT_FLOW_TEAM_RUNS = text("SELECT 1 FROM flow_team_runs WHERE issue_id=:issue AND open_slot IS NOT NULL")


BUSY_SELECT_FLOW_TEAM_RUNS = text("""SELECT 1 FROM flow_team_runs WHERE project_id=:project AND machine_id=:machine
        AND open_slot IS NOT NULL LIMIT 1""")


_RUN = """SELECT r.*,i.identifier,i.title,g.name AS giver_name,m.name AS machine_name,m.last_seen_at,m.user_id AS owner_id,
        (m.revoked_at IS NOT NULL OR mu.status<>'ACTIVE') AS gone
        FROM flow_team_runs r JOIN issues i ON i.id=r.issue_id JOIN users g ON g.id=r.given_by_id
        LEFT JOIN developer_machines m ON m.id=r.machine_id LEFT JOIN users mu ON mu.id=m.user_id"""


ISSUE_RUNS_SELECT_FLOW_TEAM_RUNS = text(f"""{_RUN} WHERE r.issue_id=:issue AND r.workspace_id=:workspace
        ORDER BY r.created_at DESC LIMIT 10""")


PROJECT_RUNS_SELECT_FLOW_TEAM_RUNS = text(f"""{_RUN} WHERE r.project_id=:project AND {workspace_team_scope("i")}
        ORDER BY r.open_slot NULLS LAST,r.created_at DESC LIMIT 50""")


RUN_SELECT_FLOW_TEAM_RUNS = text(f"""{_RUN} WHERE r.id=:id AND r.workspace_id=:workspace FOR UPDATE OF r""")


ANSWERS_SELECT_FLOW_TEAM_ANSWERS = text("""SELECT a.id,a.run_id,a.ask_id,a.option,a.status,a.created_at,u.name FROM flow_team_answers a
        JOIN users u ON u.id=a.answered_by_id WHERE a.run_id = ANY(:runs) ORDER BY a.created_at""")


HELD_SELECT_FLOW_TEAM_RUNS = text("""SELECT * FROM flow_team_runs WHERE machine_id=:machine AND (open_slot IS NOT NULL OR id = ANY(:ids))
        ORDER BY id FOR UPDATE""")


# What this computer may be handed: what it took and never spoke of, then the oldest that wait for a project it runs.
# VI: Những gì có thể giao cho máy này: lần nó đã nhận mà chưa báo gì, rồi tới lần chờ lâu nhất của các dự án nó chạy.
OFFERS_SELECT_FLOW_TEAM_RUNS = text("""SELECT r.*,i.identifier,i.title,i.description,i.archived_at,i.project_id AS now_in,
        t.enabled,t.machine_id AS team_machine,t.flows,g.name AS giver_name,g.status AS giver_status,
        EXISTS(SELECT 1 FROM flow_team_members fm WHERE fm.project_id=r.project_id AND fm.user_id=r.given_by_id
            AND fm.agreed_at IS NOT NULL) AS agreed
        FROM flow_team_runs r JOIN issues i ON i.id=r.issue_id JOIN users g ON g.id=r.given_by_id
        JOIN flow_teams t ON t.project_id=r.project_id
        WHERE r.open_slot IS NOT NULL AND r.stop_requested_at IS NULL AND r.id <> ALL(:reported)
        AND ((r.status='STARTING' AND r.machine_id=:machine) OR (r.status='QUEUED' AND t.machine_id=:machine))
        ORDER BY r.status DESC,r.created_at,r.id LIMIT 100 FOR UPDATE OF r SKIP LOCKED""")


WAITING_SELECT_FLOW_TEAM_ANSWERS = text("""SELECT a.id,a.run_id,a.ask_id,a.option,a.commit,a.answered_by_id,u.name FROM flow_team_answers a
        JOIN flow_team_runs r ON r.id=a.run_id JOIN users u ON u.id=a.answered_by_id
        WHERE r.machine_id=:machine AND r.status='ASKING' AND a.status='WAITING' ORDER BY a.created_at""")


MACHINE_TEAMS_SELECT_FLOW_TEAMS = text("""SELECT t.project_id,t.enabled,p.name FROM flow_teams t JOIN projects p ON p.id=t.project_id
        WHERE t.machine_id=:machine ORDER BY p.name""")
