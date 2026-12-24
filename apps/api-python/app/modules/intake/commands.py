"""Write SQL statements of this package, kept in one place for schema review.

VI: Các câu SQL ghi của package này, gom một chỗ để rà khi schema đổi.
"""

from sqlalchemy import text

JOIN_INSERT_INTAKE_PARTICIPANTS = text("""INSERT INTO intake_participants(portal_id, user_id, joined_at) VALUES (:portal_id, :user_id, :now)
    ON CONFLICT (portal_id, user_id) DO NOTHING RETURNING user_id""")


# Takes the next number and checks again that the portal still accepts posts; the row lock makes
# numbers unique without gaps under concurrent posts.
# VI: Lấy số kế tiếp và kiểm tra lại cổng còn nhận bài; khoá dòng giữ số không trùng, không hụt khi
# VI: nhiều người gửi cùng lúc.
NEXT_NUMBER_UPDATE_INTAKE_PORTALS = text("""UPDATE intake_portals SET submission_seq = submission_seq + 1
    WHERE id = :portal_id AND status = 'open' AND archived_at IS NULL RETURNING submission_seq""")


SUBMIT_INSERT_INTAKE_SUBMISSIONS = text("""INSERT INTO intake_submissions(id, portal_id, number, submitter_id, department, content, client_key, created_at, updated_at)
    VALUES (:id, :portal_id, :number, :user_id, :department, :content, :client_key, :now, :now)""")


ADD_MESSAGE_INSERT_INTAKE_MESSAGES = text("""INSERT INTO intake_messages(id, submission_id, author_id, kind, content, data, created_at)
    VALUES (:id, :submission_id, :author_id, :kind, :content, CAST(:data AS jsonb), :now)""")


SET_STATE_UPDATE_INTAKE_SUBMISSIONS = text("""UPDATE intake_submissions SET state = :state, waiting_since = NULL,
    reopened_at = COALESCE(CAST(:reopened_at AS timestamp), reopened_at), version = version + 1, updated_at = :now WHERE id = :id""")


CREATE_PORTAL_INSERT_INTAKE_PORTALS = text("""INSERT INTO intake_portals(id, workspace_id, team_id, name, intro, share_token, created_by, created_at, updated_at)
    VALUES (:id, :workspace_id, :team_id, :name, :intro, :share_token, :user_id, :now, :now)""")


UPDATE_PORTAL_UPDATE_INTAKE_PORTALS = text("""UPDATE intake_portals SET name = :name, intro = :intro, status = :status, share_token = :share_token,
    archived_at = :archived_at, updated_at = :now WHERE id = :id""")


SET_PROJECTS_DELETE_INTAKE_PORTAL_PROJECTS = text("DELETE FROM intake_portal_projects WHERE portal_id = :portal_id")


SET_PROJECTS_INSERT_INTAKE_PORTAL_PROJECTS = text("""INSERT INTO intake_portal_projects(portal_id, project_id)
    SELECT :portal_id, unnest(CAST(:project_ids AS text[]))""")


REMOVE_PARTICIPANT_UPDATE_INTAKE_PARTICIPANTS = text("""UPDATE intake_participants SET removed_at = :removed_at, removed_by = :removed_by
    WHERE portal_id = :portal_id AND user_id = :user_id RETURNING user_id""")
