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


SUBMIT_INSERT_INTAKE_SUBMISSIONS = text("""INSERT INTO intake_submissions(id, portal_id, number, submitter_id, on_behalf_id, department, content, client_key, created_at, updated_at)
    VALUES (:id, :portal_id, :number, :user_id, :on_behalf_id, :department, :content, :client_key, :now, :now)""")


ADD_MESSAGE_INSERT_INTAKE_MESSAGES = text("""INSERT INTO intake_messages(id, submission_id, result_id, author_id, via_mcp, kind, content, data, created_at)
    VALUES (:id, :submission_id, :result_id, :author_id, :via_mcp, :kind, :content, CAST(:data AS jsonb), :now)""")


# A reopened request will be answered again, and that answer is announced even when it is the same.
# VI: Yêu cầu mở lại sẽ được trả lời lần nữa, và câu trả lời đó vẫn được báo dù giống lần trước.
SET_STATE_UPDATE_INTAKE_SUBMISSIONS = text("""UPDATE intake_submissions SET state = :state, waiting_since = :waiting_since,
    notified_status = CASE WHEN CAST(:reopened_at AS timestamp) IS NULL THEN notified_status END,
    reopened_at = COALESCE(CAST(:reopened_at AS timestamp), reopened_at), version = version + 1, updated_at = :now WHERE id = :id""")


# Somebody a colleague sent a request for before they ever signed in. The company directory vouches for
# the address; the time of the last sign-in stays empty.
# VI: Người được đồng nghiệp gửi hộ yêu cầu khi chưa từng đăng nhập. Danh bạ công ty xác nhận địa chỉ này;
# VI: mốc đăng nhập gần nhất để trống.
NEW_PERSON_INSERT_USERS = text("""INSERT INTO users(id, email, name, timezone, is_platform_admin, email_verified_at, status, created_at, updated_at)
    VALUES (:id, :email, :name, 'Asia/Ho_Chi_Minh', false, :now, 'ACTIVE', :now, :now)""")


ADD_REVISION_INSERT_INTAKE_REVISIONS = text("""INSERT INTO intake_revisions(id, submission_id, number, author_id, by_team, department, content, file_ids, created_at)
    VALUES (:id, :submission_id, :number, :author_id, :by_team, :department, :content, CAST(:file_ids AS text[]), :now)""")


# A new version number makes everyone who read the old text, an agent too, read it again.
# VI: Tăng version để ai đã đọc bản cũ, kể cả agent, phải đọc lại.
EDIT_UPDATE_INTAKE_SUBMISSIONS = text("""UPDATE intake_submissions SET department = :department, content = :content, version = version + 1, updated_at = :now
    WHERE id = :id""")


CREATE_PORTAL_INSERT_INTAKE_PORTALS = text("""INSERT INTO intake_portals(id, workspace_id, team_id, name, default_department, share_token, created_by, created_at, updated_at)
    VALUES (:id, :workspace_id, :team_id, :name, :default_department, :share_token, :user_id, :now, :now)""")


UPDATE_PORTAL_UPDATE_INTAKE_PORTALS = text("""UPDATE intake_portals SET name = :name, default_department = :default_department, status = :status, share_token = :share_token,
    archived_at = :archived_at, updated_at = :now WHERE id = :id""")


SAVE_INTRO_UPDATE_INTAKE_PORTALS = text("UPDATE intake_portals SET intro = :intro, intro_format = 'markdown', updated_at = :now WHERE id = :id")


DROP_FILES_DELETE_ATTACHMENTS = text("""DELETE FROM attachments WHERE entity_type = 'intake-portal' AND entity_id = :portal_id
    AND NOT id = ANY(CAST(:kept AS text[])) RETURNING object_key""")


SET_PROJECTS_DELETE_INTAKE_PORTAL_PROJECTS = text("DELETE FROM intake_portal_projects WHERE portal_id = :portal_id")


SET_PROJECTS_INSERT_INTAKE_PORTAL_PROJECTS = text("""INSERT INTO intake_portal_projects(portal_id, project_id)
    SELECT :portal_id, unnest(CAST(:project_ids AS text[]))""")


REMOVE_PARTICIPANT_UPDATE_INTAKE_PARTICIPANTS = text("""UPDATE intake_participants SET removed_at = :removed_at, removed_by = :removed_by
    WHERE portal_id = :portal_id AND user_id = :user_id RETURNING user_id""")


NEXT_ITEM_UPDATE_INTAKE_PORTALS = text("UPDATE intake_portals SET item_seq = item_seq + 1 WHERE id = :portal_id RETURNING item_seq")


ADD_ITEM_INSERT_INTAKE_ITEMS = text("""INSERT INTO intake_items(id, portal_id, number, issue_id, title, body, created_at, updated_at)
    VALUES (:id, :portal_id, :number, :issue_id, :title, :body, :now, :now)""")


SET_ITEM_FILES_DELETE_INTAKE_ITEM_FILES = text("DELETE FROM intake_item_files WHERE item_id = :item_id")


SET_ITEM_FILES_INSERT_INTAKE_ITEM_FILES = text("""INSERT INTO intake_item_files(item_id, attachment_id, position)
    SELECT :item_id, chosen.id, chosen.position FROM unnest(CAST(:attachment_ids AS text[])) WITH ORDINALITY AS chosen(id, position)""")


# A part decided again replaces its earlier result; the work that result created is left alone.
# VI: Phần được quyết định lại thay kết quả cũ; việc mà kết quả cũ đã tạo thì giữ nguyên.
REPLACE_RESULTS_DELETE_INTAKE_RESULTS = text(
    "DELETE FROM intake_results WHERE submission_id = :submission_id AND position = ANY(CAST(:positions AS integer[]))"
)


ADD_RESULT_INSERT_INTAKE_RESULTS = text("""INSERT INTO intake_results(id, submission_id, position, part, outcome, item_id, explanation, proposed, decided_by, decided_at, created_at)
    VALUES (:id, :submission_id, :position, :part, :outcome, :item_id, :explanation, :proposed, :user_id, :now, :now)""")


UPDATE_ITEM_UPDATE_INTAKE_ITEMS = text("""UPDATE intake_items SET title = :title, body = :body, close_note = :close_note, version = version + 1, updated_at = :now
    WHERE id = :id""")


SET_VISIBILITY_UPDATE_INTAKE_ITEMS = text("""UPDATE intake_items SET visibility = :visibility, version = version + 1, updated_at = :now,
    published_by = CASE WHEN :visibility = 'published' THEN :user_id ELSE published_by END,
    published_at = CASE WHEN :visibility = 'published' THEN CAST(:now AS timestamp) ELSE published_at END
    WHERE id = ANY(CAST(:item_ids AS text[])) AND visibility <> :visibility""")


SET_EMAIL_UPDATE_INTAKE_PARTICIPANTS = text("""UPDATE intake_participants SET email_enabled = :enabled
    WHERE portal_id = :portal_id AND user_id = :user_id AND removed_at IS NULL RETURNING email_enabled""")


# One API process at a time looks for news, so nothing is announced twice.
# VI: Mỗi lúc chỉ một tiến trình API đi tìm tin mới, nên không có gì bị báo hai lần.
NOTICES_LOCK = text("SELECT pg_try_advisory_xact_lock(hashtextextended('intake-notices', 0))")


REACHED_UPDATE_INTAKE_SUBMISSIONS = text("UPDATE intake_submissions SET notified_status = :reached WHERE id = :id")


# The email queue hangs on a notification. No Inbox lists this kind, and the sender needs no
# membership. The table's trigger may queue the same row for someone who turned all email on.
# VI: Hàng đợi email gắn với một thông báo. Không Inbox nào liệt kê loại này, và người gửi không cần
# VI: là thành viên. Trigger của bảng có thể xếp hàng cùng dòng này cho người đã bật mọi email.
QUEUE_EMAIL_INSERT_NOTIFICATIONS = text("""WITH made AS (
        INSERT INTO notifications(id, workspace_id, user_id, type, entity_type, entity_id, data, created_at)
        VALUES (:id, :workspace_id, :user_id, 'intake.email', 'intake-submission', :submission_id, CAST(:data AS jsonb), :now) RETURNING id)
    INSERT INTO notification_email_deliveries(notification_id) SELECT id FROM made ON CONFLICT DO NOTHING""")


# One person signing in and one being picked from the directory must not both create the account.
# VI: Một người đang đăng nhập và đang được chọn từ danh bạ không được tạo hai tài khoản.
ACCOUNT_LOCK = text("SELECT pg_advisory_xact_lock(hashtextextended('microsoft-account:' || :account, 0))")
