from __future__ import annotations

from sqlalchemy import text

# `holder` is the computer that had the project when it was looked at: with no row to lock yet, two may publish at once, and only the
# first gets it. Tasks are taken again only after the lead turned them on for the new computer.
# VI: `holder` là máy đang có dự án lúc được xem: khi chưa có dòng để khoá, hai máy có thể cùng đưa lên và chỉ máy đầu tiên được nhận.
# VI: Chỉ nhận task trở lại sau khi trưởng dự án bật cho máy mới.
PUBLISH_UPSERT_FLOW_TEAMS = text("""INSERT INTO flow_teams (project_id,workspace_id,machine_id,flows,created_at,updated_at)
        VALUES (:project,:workspace,:machine,CAST(:flows AS jsonb),:now,:now)
        ON CONFLICT (project_id) DO UPDATE SET machine_id=EXCLUDED.machine_id,flows=EXCLUDED.flows,updated_at=EXCLUDED.updated_at,
        enabled=flow_teams.enabled AND flow_teams.machine_id IS NOT DISTINCT FROM EXCLUDED.machine_id
        WHERE flow_teams.machine_id IS NOT DISTINCT FROM CAST(:holder AS text) RETURNING project_id""")


# The computer's list is the whole of it: whoever is not on it has not been agreed to.
# VI: Danh sách của máy tính là trọn vẹn: ai không có trong đó thì chưa được đồng ý.
AGREE_UPDATE_FLOW_TEAM_MEMBERS = text("""UPDATE flow_team_members
        SET agreed_at=CASE WHEN user_id = ANY(:people) THEN COALESCE(agreed_at,CAST(:now AS timestamp)) END WHERE project_id=:project""")


RELEASE_UPDATE_FLOW_TEAMS = text("""UPDATE flow_teams SET machine_id=NULL,flows='[]',enabled=false,updated_at=:now
        WHERE machine_id=:machine AND (CAST(:project AS text) IS NULL OR project_id=:project) RETURNING project_id""")


CLEAR_UPDATE_FLOW_TEAM_MEMBERS = text("UPDATE flow_team_members SET agreed_at=NULL WHERE project_id = ANY(:projects)")


ENABLE_UPDATE_FLOW_TEAMS = text("UPDATE flow_teams SET enabled=:enabled,updated_at=:now WHERE project_id=:project")


DROP_DELETE_FLOW_TEAM_MEMBERS = text("DELETE FROM flow_team_members WHERE project_id=:project AND user_id <> ALL(:people)")


ADD_INSERT_FLOW_TEAM_MEMBERS = text("""INSERT INTO flow_team_members (project_id,user_id,added_by_id,created_at)
        SELECT :project,person,:by,:now FROM unnest(CAST(:people AS text[])) AS person ON CONFLICT DO NOTHING""")


GIVE_INSERT_FLOW_TEAM_RUNS = text("""INSERT INTO flow_team_runs
        (id,workspace_id,project_id,issue_id,given_by_id,flow_name,flow_hash,steps,task_hash,created_at,updated_at)
        VALUES (:id,:workspace,:project,:issue,:by,:flow,:hash,CAST(:steps AS jsonb),:task,:now,:now)""")


CLAIM_UPDATE_FLOW_TEAM_RUNS = text("""UPDATE flow_team_runs SET status='STARTING',machine_id=:machine,updated_at=:now WHERE id=:id""")


REPORT_UPDATE_FLOW_TEAM_RUNS = text("""UPDATE flow_team_runs SET status=:status,rev=:rev,code=:code,state=CAST(:state AS jsonb),
        pr_url=COALESCE(:pr,pr_url),updated_at=:now WHERE id=:id""")


END_UPDATE_FLOW_TEAM_RUNS = text("""UPDATE flow_team_runs SET status=:status,code=:code,open_slot=NULL,finished_at=:now,updated_at=:now
        WHERE id=:id AND open_slot IS NOT NULL""")


END_QUEUED_UPDATE_FLOW_TEAM_RUNS = text("""UPDATE flow_team_runs SET status='REFUSED',code='team_off',open_slot=NULL,finished_at=:now,
        updated_at=:now WHERE project_id = ANY(:projects) AND status='QUEUED'""")


END_GONE_UPDATE_FLOW_TEAM_RUNS = text("""UPDATE flow_team_runs SET status='FAILED',code='machine_gone',open_slot=NULL,finished_at=:now,
        updated_at=:now WHERE machine_id=:machine AND open_slot IS NOT NULL
        AND (CAST(:project AS text) IS NULL OR project_id=:project)""")


STOP_UPDATE_FLOW_TEAM_RUNS = text("""UPDATE flow_team_runs SET stop_requested_at=COALESCE(stop_requested_at,CAST(:now AS timestamp)),
        updated_at=:now WHERE id=:id""")


SEEN_UPDATE_DEVELOPER_MACHINES = text("UPDATE developer_machines SET last_seen_at=:now,agent_version=:version WHERE id=:machine")


ANSWER_INSERT_FLOW_TEAM_ANSWERS = text("""INSERT INTO flow_team_answers (id,run_id,ask_id,option,commit,answered_by_id,created_at)
        VALUES (:id,:run,:ask,:option,:commit,:by,:now)""")


# An answer nobody took in time no longer counts, so a yes cannot work long after it was given.
# VI: Câu trả lời không được nhận kịp thì hết hiệu lực, nên một lời đồng ý không thể có tác dụng rất lâu sau đó.
EXPIRE_UPDATE_FLOW_TEAM_ANSWERS = text("""UPDATE flow_team_answers SET status='EXPIRED',open_slot=NULL
        WHERE status='WAITING' AND created_at<:cutoff AND run_id = ANY(:runs)""")


TAKE_UPDATE_FLOW_TEAM_ANSWERS = text("""UPDATE flow_team_answers SET status=CASE WHEN :ok THEN 'TAKEN' ELSE 'REFUSED' END,
        open_slot=CASE WHEN :ok THEN 1 END
        WHERE id=:id AND status='WAITING' AND run_id IN (SELECT id FROM flow_team_runs WHERE machine_id=:machine)""")


AUDIT_INSERT_AUDIT_LOGS = text("""INSERT INTO audit_logs (id,workspace_id,actor_id,action,entity_type,entity_id,metadata,created_at)
        VALUES (:id,:workspace,:actor,:action,'flow-team',:project,CAST(:metadata AS jsonb),:now)""")
