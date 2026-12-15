-- New issues show their sub-issues by Issue ID ascending; Manual stays available and is saved
-- per issue once someone picks it. Existing rows keep the sort they have.
-- VI: Issue mới hiển thị sub-issue theo Issue ID tăng dần; Manual vẫn dùng được và được lưu cho
-- VI: từng issue khi có người chọn. Dòng có sẵn giữ nguyên quy tắc đang có.
ALTER TABLE "issues" ALTER COLUMN "sub_issue_sort" SET DEFAULT 'identifier-asc';
