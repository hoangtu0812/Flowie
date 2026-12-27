// Which code blocks of a chat answer may be run in a terminal, and what is typed when one is. A block is
// run only when the person presses its button, so the text typed has to be the text on the screen: any
// character that a person cannot see, or that a terminal would treat as a key, keeps the button away.
// VI: Khối code nào trong câu trả lời của chat được chạy trong terminal, và gõ gì khi chạy. Khối chỉ chạy khi
// VI: người dùng bấm nút của nó, nên chữ được gõ phải đúng chữ đang hiện: ký tự mà người ta không nhìn thấy,
// VI: hay ký tự mà terminal coi là phím, đều làm nút Chạy không xuất hiện.
// This file has no Node or DOM dependency: the interface and the tests both load it.
// VI: File này không phụ thuộc Node hay DOM: cả giao diện lẫn test đều nạp nó.

// The shells a fenced block may name. `console` and `shell-session` are left out on purpose: they mix
// prompts and output with commands, so they cannot be typed word for word.
// VI: Các shell mà một khối có rào được ghi. `console` và `shell-session` cố ý không có: chúng lẫn dấu nhắc và
// VI: output với lệnh, nên không gõ nguyên văn được.
const SHELLS = new Set(['bash', 'sh', 'zsh', 'shell', 'powershell', 'pwsh', 'ps1']);

// The most the terminal channel takes in one command (src/ai/ipc.ts cuts a longer one without a word,
// which would run something other than what is shown).
// VI: Mức tối đa kênh terminal nhận cho một lệnh (src/ai/ipc.ts cắt lệnh dài hơn mà không báo, tức là chạy
// VI: khác với chữ đang hiện).
export const MOST_COMMAND = 20_000;

// Characters with no width or no visible mark that \p{C} and \p{Z} do not cover: Hangul and Khmer fillers,
// braille blank, combining grapheme joiner, Mongolian and emoji variation selectors.
// VI: Ký tự không có độ rộng hoặc không có nét hiện ra mà \p{C} và \p{Z} không bao gồm: ký tự đệm Hangul và
// VI: Khmer, ô braille trống, combining grapheme joiner, variation selector của tiếng Mông Cổ và emoji.
const BLANK = /[͏ᅟᅠ឴឵᠋-᠍⠀ㅤ︀-️ﾠ]|[\u{E0100}-\u{E01EF}]/u;

// Whether every character is what it looks like: letters, digits, marks, one ordinary space, and line
// breaks. Control characters (tab and carriage return included, since a terminal reads a tab as
// completion), format characters (zero-width, bidirectional, BOM, soft hyphen, tags), private-use and
// unassigned characters, and every space other than U+0020 fail.
// VI: Mọi ký tự có đúng là điều nó trông như không: chữ, số, dấu, một dấu cách thường, và xuống dòng. Ký tự điều
// VI: khiển (kể cả tab và carriage return, vì terminal đọc tab là gợi ý hoàn thành), ký tự định dạng (zero-width,
// VI: hai chiều, BOM, soft hyphen, tag), ký tự private-use và chưa gán, và mọi dấu cách khác U+0020 đều không qua.
export function isPlain(text: string) {
   for (const character of text) {
      if (character === ' ' || character === '\n') continue;
      if (/[\p{C}\p{Z}]/u.test(character) || BLANK.test(character)) return false;
   }
   return true;
}

// The command a block runs, or undefined when it has no Run button. `language` is the first word after the
// opening fence. `closed` says the fence was closed, so a turn stopped in the middle of a block (text cut
// off) is never run. `fenced` leaves out indented blocks, which a list or a quote can produce by accident.
// VI: Lệnh mà khối chạy, hoặc undefined khi khối không có nút Chạy. `language` là từ đầu sau rào mở. `closed`
// VI: nói rằng rào đã đóng, nên lượt bị dừng giữa khối (chữ bị cụt) không bao giờ được chạy. `fenced` loại khối
// VI: thụt đầu dòng, thứ mà danh sách hay trích dẫn có thể tạo ra ngoài ý muốn.
export function commandOf(
   block: { language?: string; code: string; fenced: boolean; closed: boolean }
) {
   const { language, fenced, closed } = block;
   if (!fenced || !closed) return undefined;
   // The block's text without the line break the parser puts after the last line.
   // VI: Chữ của khối bỏ dòng mới mà parser đặt sau dòng cuối.
   const command = block.code.replace(/\n$/, '');
   if (!command.trim() || command.length > MOST_COMMAND || !isPlain(command)) return undefined;
   const named = language?.toLowerCase();
   if (named ? !SHELLS.has(named) : command.includes('\n')) return undefined;
   return command;
}

// What is typed into the terminal for a command: each line ends with Enter, as when a person types it, so
// the lines go in order in zsh and in PowerShell (an unfinished `if` or here-string goes on to the next).
// The final Enter comes from the terminal's startup command.
// VI: Điều được gõ vào terminal cho một lệnh: mỗi dòng kết thúc bằng Enter, như khi người ta tự gõ, nên các dòng
// VI: chạy theo thứ tự trong zsh và PowerShell (`if` hay here-string chưa xong thì sang dòng kế). Enter cuối do
// VI: lệnh khởi động của terminal thêm.
export const typedOf = (command: string) => command.replaceAll('\n', '\r');

// Whether the block's fence was closed, from the Markdown the block came from: the first line opens with a
// run of backticks or tildes and the last line closes it with at least as many of the same character.
// VI: Rào của khối đã đóng chưa, tính từ Markdown sinh ra khối: dòng đầu mở bằng chuỗi backtick hay dấu ngã và
// VI: dòng cuối đóng bằng ít nhất chừng đó ký tự cùng loại.
export function fenceOf(source: string) {
   const lines = source.replace(/\n+$/, '').split('\n');
   const opening = /^[ \t>]*(`{3,}|~{3,})/.exec(lines[0]);
   if (!opening) return { fenced: false, closed: false };
   const closing = lines.length > 1 && /^[ \t>]*(`{3,}|~{3,})[ \t]*$/.exec(lines[lines.length - 1]);
   return {
      fenced: true,
      closed:
         !!closing && closing[1][0] === opening[1][0] && closing[1].length >= opening[1].length,
   };
}

// The kind of a Mermaid diagram: its first word, after front matter and comments; `graph` is Mermaid's older name of a flowchart.
// A comment takes its whole line: free to end anywhere, a line of `%` would be tried in every split and hold the window for ever.
// VI: Loại của sơ đồ Mermaid: từ đầu tiên sau phần khai báo và ghi chú; `graph` là tên cũ của flowchart.
// VI: Ghi chú ăn hết cả dòng: nếu được dừng ở bất kỳ đâu, một dòng toàn `%` sẽ bị thử mọi cách chia và làm đứng cửa sổ mãi.
export const diagramKind = (source: string) =>
   /^(?:\s*(?:%%[^\n]*(?:\n|$)|---[\s\S]*?\n---))*\s*([\w-]+)/.exec(source)?.[1]?.replace(/^graph$/, 'flowchart');
