-- Optional start and end dates of a sub project, shown on the project Timeline. Additive only.
-- VI: Ngày bắt đầu và kết thúc (tuỳ chọn) của sub project, hiện trên Timeline dự án. Chỉ thêm mới.
ALTER TABLE "sub_project_labels" ADD COLUMN "start_date" TIMESTAMP(3),
ADD COLUMN "end_date" TIMESTAMP(3);
