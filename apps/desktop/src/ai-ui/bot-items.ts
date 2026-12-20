// What the Home column shows about a bot's items and schedule, without the app (DTD-1738, DTD-1776, DTD-1793): what
// a Waiting item waits for, the item groups, a project's two letters, a next run written short, and which file of
// the bot's home a link in an item opens.
// VI: Cột Home hiện gì về các việc và lịch của bot, không cần app (DTD-1738, DTD-1776, DTD-1793): việc Waiting đang
// VI: chờ gì, các nhóm việc, hai chữ của dự án, lần chạy tới viết ngắn, và link trong item mở file nào trong nhà bot.

// The first line of the item's note, markdown marks dropped and cut to `max` characters; empty when the bot
// wrote no note. The full note stays in the item's detail.
// VI: Dòng đầu của note, bỏ dấu markdown và cắt còn `max` ký tự; rỗng khi bot không ghi note. Note đầy đủ nằm
// VI: trong chi tiết của việc.
export function waitingOn(note?: string, max = 60) {
   const line =
      (note ?? '')
         .split('\n')
         .map((text) => text.replace(/^[\s>#*-]+/, '').replace(/[*_`]/g, '').trim())
         .find(Boolean) ?? '';
   return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

type Item = { status: string; updatedAt: number; closedAt?: number };

// The Home column's groups (DTD-1776): Needs you, the other open items in the daemon's order, and the closed
// ones newest first by when they closed (an item closed before `closedAt` was kept falls back to its update).
// VI: Các nhóm của cột Home (DTD-1776): Cần bạn, các việc đang mở khác theo thứ tự daemon, và việc đã đóng mới
// VI: nhất trước theo lúc đóng (việc đóng trước khi có `closedAt` thì lấy lúc cập nhật).
export function partitionBotItems<T extends Item>(items: T[]) {
   const closedAt = (item: T) => item.closedAt ?? item.updatedAt;
   return {
      needsYou: items.filter(({ status }) => status === 'needs_you'),
      open: items.filter(({ status }) => ['planned', 'working', 'waiting'].includes(status)),
      closed: items.filter(({ status }) => status === 'done' || status === 'canceled').sort((a, b) => closedAt(b) - closedAt(a)),
   };
}

// Two letters for a project's tile: the first letter of its first two words ("AI-Platform" → "AP"), or the
// first two of a single word ("Flowie" → "FL"); "?" when the name has no letter or digit.
// VI: Hai chữ cho ô dự án: chữ đầu của hai từ đầu ("AI-Platform" → "AP"), hoặc hai chữ đầu nếu chỉ một từ
// VI: ("Flowie" → "FL"); "?" khi tên không có chữ hay số.
export function projectMonogram(name: string) {
   const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
   const [first = '', second] = words;
   const letters = second ? first.slice(0, 1) + second.slice(0, 1) : first.slice(0, 2);
   return letters.toUpperCase() || '?';
}

// The repo a bot's saved project names, matched as the daemon's originRepo does: by display name, or by path with
// either slash, no trailing slash and any letter case (the New bot dialog saves the path, the old Home column saved
// the name). Undefined when nothing matches, so the caller can show the saved value itself.
// shortcut: no realpath (the renderer has no fs), so a symlink or junction to a repo does not match; add an IPC call if that comes up.
// VI: Repo mà project đã lưu của bot chỉ tới, khớp như originRepo của daemon: theo tên hiển thị, hoặc theo đường dẫn
// VI: với dấu gạch bất kỳ, không có gạch cuối và không phân biệt hoa thường (hộp New bot lưu đường dẫn, cột Home cũ
// VI: lưu tên). Undefined khi không khớp, để nơi gọi hiện chính giá trị đã lưu.
export function boundRepo<Repo extends { displayName: string; path: string }>(repos: Repo[], project?: string): Repo | undefined {
   const key = (value: string) => value.trim().replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
   const wanted = project ? key(project) : '';
   return wanted ? repos.find(({ displayName, path }) => displayName.trim().toLowerCase() === wanted || key(path) === wanted) : undefined;
}

// A next run as Orca writes it: "12 PM" or "3:30 PM" today, "Fri 8 AM" within the coming week, "Dec 20"
// further out (or for a day already past); empty when there is no run.
// VI: Lần chạy tới theo cách Orca ghi: "12 PM" hoặc "3:30 PM" trong ngày, "Fri 8 AM" trong tuần tới, "Dec 20"
// VI: khi xa hơn (hoặc ngày đã qua); rỗng khi không có lần chạy.
export function shortSchedule(at?: number, now = Date.now()) {
   if (!at) return '';
   const when = new Date(at);
   const day = (time: number) => new Date(time).setHours(0, 0, 0, 0);
   const days = Math.round((day(at) - day(now)) / 86_400_000);
   if (days < 0 || days > 6) return when.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
   const time = when.toLocaleTimeString('en-US', { hour: 'numeric', ...(when.getMinutes() ? { minute: '2-digit' } : {}) });
   return days === 0 ? time : `${when.toLocaleDateString('en-US', { weekday: 'short' })} ${time}`;
}

// The file of the bot's home a link in an item names, as a path relative to the home with `/`, or undefined when
// the link is not a file of that home: a web or mail link, an absolute path elsewhere, or a path that climbs out
// with `..`. An absolute path or file:// URL inside the home is made relative. This only decides what the link
// opens; reading the file is still refused by the app outside the home of the bot on screen.
// VI: File trong nhà của bot mà link trong item chỉ tới, dạng đường dẫn tương đối với nhà, dùng `/`, hoặc undefined
// VI: khi link không phải file của nhà đó: link web hay mail, đường dẫn tuyệt đối ở nơi khác, hay đường dẫn trèo ra
// VI: ngoài bằng `..`. Đường dẫn tuyệt đối hay URL file:// nằm trong nhà được đổi thành tương đối. Hàm này chỉ quyết
// VI: định link mở gì; việc đọc file vẫn bị app từ chối nếu ngoài nhà của bot đang hiện.
export function botFileOf(home: string, href: string) {
   let path = href.trim().replace(/[?#].*$/, '');
   try {
      path = decodeURIComponent(path);
   } catch {
      return undefined;
   }
   path = path.replace(/^file:\/\//i, '').replaceAll('\\', '/').replace(/^\/([a-z]:)/i, '$1');
   if (/^([a-z]:)?\//i.test(path)) {
      // An absolute path must be inside the home; a Windows path compares without case, as its file system does.
      // VI: Đường dẫn tuyệt đối phải nằm trong nhà; đường dẫn Windows so không phân biệt hoa thường, như hệ thống file của nó.
      const root = `${home.replaceAll('\\', '/').replace(/\/+$/, '')}/`;
      const windows = /^[a-z]:/i.test(root);
      if (!(windows ? path.toLowerCase().startsWith(root.toLowerCase()) : path.startsWith(root))) return undefined;
      path = path.slice(root.length);
   }
   const parts = path.split('/').filter((part) => part && part !== '.');
   if (!parts.length || parts.some((part) => part === '..' || part.includes(':'))) return undefined;
   return parts.join('/');
}

type Asked = {
   ask?: string;
   options?: string[];
   recommended?: number;
   questions?: { text: string; options?: string[]; recommended?: number; answer?: string; skipped?: boolean }[];
};

// The questions of a Needs you item: its list, or the one question an older daemon wrote only as ask and options.
// VI: Các câu hỏi của item Cần bạn: danh sách của nó, hoặc một câu hỏi mà daemon cũ chỉ ghi bằng ask và options.
export function questionsOf(item: Asked) {
   if (item.questions?.length) return item.questions;
   return item.ask ? [{ text: item.ask, options: item.options, recommended: item.recommended }] : [];
}
