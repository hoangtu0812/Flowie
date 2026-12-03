export const messages: Readonly<Record<string, string>> = {
   'Assign the task before handing it to AI.': 'Giao task cho một người trước khi giao cho AI.',
   "The task's project has no repository yet.": 'Dự án của task chưa cấu hình repository.',
   '{name} has not paired a developer machine. Install flowie-agent first.':
      '{name} chưa ghép máy developer nào. Hãy cài flowie-agent trước.',
   '{name} has not chosen an active machine in Settings → Developer machines.':
      '{name} chưa chọn máy active trong Settings → Máy developer.',
   '{machine} has never connected. Run `flowie-agent run` on it.':
      '{machine} chưa kết nối lần nào. Chạy `flowie-agent run` trên máy đó.',
   'Claude Code is not installed on {machine}.': 'Máy {machine} chưa cài Claude Code.',
   'Claude Code is not signed in on {machine}. Run `claude` and sign in.':
      'Claude Code trên {machine} chưa đăng nhập. Chạy `claude` và đăng nhập.',
   "{machine} has not mapped this project's repository. Run `flowie-agent repos add <folder>`.":
      '{machine} chưa map repository của dự án. Chạy `flowie-agent repos add <thư mục>`.',
   '{machine} is offline. The job will wait until it reconnects.':
      '{machine} đang offline. Job sẽ chờ đến khi máy kết nối lại.',
   '{machine} is online and ready.': '{machine} đang online và sẵn sàng.',
   'Hand to AI': 'Giao cho AI',
   'Hand to AI · {repository}': 'Giao cho AI · {repository}',
   'Cancel AI job': 'Huỷ job AI',
   'Task handed to AI.': 'Đã giao task cho AI.',
   'AI job canceled.': 'Đã huỷ job AI.',
   'Waiting for the machine': 'Đang chờ máy nhận',
   'Picked up by {machine}': '{machine} đã nhận',
   'Running on {machine}': 'Đang chạy trên {machine}',
   'Done': 'Hoàn tất',
   'Failed': 'Thất bại',
   'Canceled': 'Đã huỷ',
   'Attempt {attempt}': 'Lần thử {attempt}',
   'Progress': 'Tiến độ',
   'Received': 'Tiếp nhận',
   'Create branch': 'Tạo branch',
   'Implement': 'Implement',
   'Test': 'Test',
   'Open pull request': 'Tạo pull request',
   'Waiting for review': 'Chờ review',
   'Pull request opened, waiting for review': 'Đã mở pull request, đang chờ review',
   'Last AI job failed: {error}': 'Job AI gần nhất thất bại: {error}',
   'Show log': 'Xem log',
   'Pull request updated, waiting for review': 'Đã cập nhật pull request, đang chờ review',
   'Update pull request': 'Cập nhật pull request',
   'Fix conflicts': 'Sửa conflict',
   'Address review': 'Xử lý góp ý review',
   'Merge the base branch into this pull request and let AI resolve the conflicts':
      'Merge nhánh base vào pull request này và để AI gỡ conflict',
   'Let AI make the changes the reviewers asked for on this pull request':
      'Để AI sửa theo góp ý của reviewer trên pull request này',
   'Handed to AI.': 'Đã giao cho AI.',
   'AI did not take the comment: {error}': 'AI không nhận comment: {error}',
   'Pull request': 'Pull request',
   'The operation failed.': 'Thao tác thất bại.',
};
