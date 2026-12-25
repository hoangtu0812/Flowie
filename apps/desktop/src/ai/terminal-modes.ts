// What a full-screen program (Claude Code, vim) asks of the terminal while it runs. One that was cut off never takes it back, and
// the shell then gets every move of the mouse as typed text ("35;47;14M").
// VI: Những gì chương trình toàn màn hình (Claude Code, vim) yêu cầu terminal khi chạy. Chương trình bị cắt ngang không trả lại, và
// VI: shell nhận mọi cú di chuột thành chữ gõ vào ("35;47;14M").
const off = (modes: number[]) => modes.map((mode) => `\x1b[?${mode}l`).join('');
// The mouse only: a shell at its prompt has asked for bracketed paste and its own arrow keys, which must stay.
// VI: Chỉ phần chuột: shell đang ở dấu nhắc đã tự yêu cầu dán có đánh dấu và kiểu phím mũi tên của nó, phải giữ nguyên.
export const MOUSE_OFF = off([9, 1000, 1002, 1003, 1005, 1006, 1015, 1016]);
// Everything, for a screen whose programs have all ended. VI: Tất cả, cho màn hình mà mọi chương trình của nó đã kết thúc.
export const PLAIN_MODES = `${MOUSE_OFF}${off([1004, 2004])}\x1b[!p`;
// Input made only of reports of the mouse, never of keys. VI: Đầu vào chỉ gồm báo cáo chuột, không phải phím.
export const isMouseReport = (text: string) => /^(?:\x1b\[<\d+;\d+;\d+[Mm])+$/.test(text);
