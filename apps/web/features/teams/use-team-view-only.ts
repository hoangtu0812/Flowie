'use client';

import { useIssuesStore } from '@/store/issues-store';

/**
 * Whether the signed-in person is a read-only member (VIEWER or GUEST) of the team: they read
 * its issues and comment, but every edit is refused by the API (403), so the UI hides or disables
 * the controls instead of failing on save. Unknown team or account (still loading) counts as not
 * view-only, so nothing flickers locked.
 * VI: Người đang đăng nhập có phải thành viên chỉ xem (VIEWER hoặc GUEST) của team hay không:
 * VI: họ đọc issue và comment nhưng mọi thao tác sửa bị API từ chối (403), nên UI ẩn hoặc khoá
 * VI: control thay vì lỗi lúc lưu. Team hoặc tài khoản chưa biết (đang tải) được coi là không
 * VI: chỉ xem, để giao diện không nháy trạng thái khoá.
 */
export function useTeamViewOnly(teamId?: string | null): boolean {
   return useIssuesStore((state) => {
      if (!teamId || !state.accountId) return false;
      const team = state.teams.find((candidate) => candidate.id === teamId);
      const role = team?.members.find((member) => member.id === state.accountId)?.role;
      return role === 'VIEWER' || role === 'GUEST';
   });
}
