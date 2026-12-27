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

// Before each prompt zsh prints a `%`, spaces up to the width it has, and goes back over the `%`. Read again at another width the spaces wrap and
// the `%` stays above the prompt, inside the result of the command. At the start of a line it says nothing, so there it is left out; after a
// last line without an end it stays, as it is how zsh says so. The spaces and the way back tell it from a `%` that a program printed.
// VI: Trước mỗi dấu nhắc, zsh in `%`, rồi khoảng trắng cho đủ bề rộng, rồi quay lại xoá `%`. Đọc lại ở bề rộng khác thì khoảng trắng bị xuống
// VI: dòng và `%` ở lại phía trên dấu nhắc, nằm trong kết quả của lệnh. Ở đầu dòng nó không nói lên điều gì nên được bỏ; sau dòng cuối thiếu
// VI: xuống dòng thì giữ, vì đó là cách zsh báo điều này. Khoảng trắng và bước quay lại phân biệt nó với `%` do chương trình in ra.
// What leads to it starts a line: the end of the one before, or a full-screen program that has left (less, vim), with what they take back. The
// sign may be any, as PROMPT_EOL_MARK sets it. Keep the `(?!...1049l)`, and no `?` after the sign: without them a long screen takes many seconds.
// VI: Phần dẫn tới nó phải mở đầu một dòng: hết dòng trước, hoặc một chương trình toàn màn hình vừa thoát (less, vim), kèm những gì chúng trả
// VI: lại. Ký hiệu có thể là bất kỳ, theo PROMPT_EOL_MARK. Giữ `(?!...1049l)` và đừng thêm `?` sau ký hiệu: nếu không, màn hình dài mất nhiều giây.
const ZSH_LINE_MARK = /(^|\n|\x1b\[\?1049l)((?:\r|\x1b[=>]|(?!\x1b\[\?1049l)\x1b\[[\d;?>]*[HJKhlmrt]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\))*)[^\s\x1b](?:\x1b\[[\d;]*m)* {8,}\r \r/g;
export const withoutLineMarks = (text: string) => text.replace(ZSH_LINE_MARK, '$1$2\x1b[0m');
