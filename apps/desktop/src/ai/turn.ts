// How a chat's turn ended, asked the same way by the daemon and the window.
// VI: Một lượt của chat đã kết thúc ra sao, để daemon và cửa sổ hỏi cùng một cách.
import type { ChatState } from './types';

// The error of a turn that the end of its session cut off, as chat.ts writes it in the record; the window shows it in both languages.
// VI: Lỗi của lượt bị ngắt vì phiên của nó kết thúc, như chat.ts ghi vào bản ghi; cửa sổ hiện nó bằng cả hai ngôn ngữ.
export const CUT = { vi: 'Bị ngắt: phiên đã dừng trước khi lượt này xong.', en: 'Interrupted: the session stopped before this turn ended.' };

// Tools that run a command, by each agent's name for them. VI: Tool chạy lệnh, theo tên mỗi agent đặt.
export const isCommand = (name: string) => /^(Bash|PowerShell|shell|local_shell|exec_command|run_command)$/i.test(name);

// What an agent says as its whole final message to stay silent, in a scheduled run. A message that is only this is never shown,
// summarised or notified; one that merely contains it is an ordinary message.
// VI: Câu agent nói làm toàn bộ tin cuối để im lặng, trong một lượt hẹn giờ. Tin chỉ có đúng câu này không bao giờ được hiện, tóm tắt hay
// VI: thông báo; tin chỉ có chứa nó là tin bình thường.
export const QUIET = '[quiet]';
export const isQuiet = (text: string) => text.trim() === QUIET;

// A chat whose turn has ended while work it started (a subagent, a test run) still runs: it is not done yet.
// VI: Chat đã hết lượt mà việc nó mở (subagent, lượt test) còn chạy: nó chưa xong.
export const runsBehind = (state?: Pick<ChatState, 'status' | 'background'>) =>
   state?.status === 'idle' && !!state.background?.length;
