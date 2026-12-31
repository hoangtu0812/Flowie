// What a person is about to send to a colleague (DTD-2422): the places in it that look secret, and the way to the home folder made short. It knows
// the usual shapes only. A password without a name beside it, one on the next line, or one cut in two is not seen, so the review always says so.
// VI: Nội dung người dùng sắp gửi cho đồng nghiệp (DTD-2422): những chỗ giống bí mật, và đường dẫn thư mục nhà được rút ngắn. Chỉ nhận ra các dạng
// VI: thường gặp. Mật khẩu không có tên đứng cạnh, nằm ở dòng sau, hoặc bị cắt đôi thì không thấy, nên bước xem lại luôn nói rõ điều đó.
// This file has no Node or DOM dependency: the interface and the tests both load it. VI: File này không phụ thuộc Node hay DOM: cả giao diện lẫn test đều nạp nó.
export type Words = { vi: string; en: string };
export type Secret = { value: string; why: Words };
export type Piece = { text: string; secret?: 'hidden' | 'open' };

const TOKEN = { vi: 'mã truy cập', en: 'access token' };
const PASSWORD = { vi: 'mật khẩu hoặc khoá', en: 'password or key' };
const ADDRESS = { vi: 'bí mật trong địa chỉ', en: 'secret in an address' };
const KEY = { vi: 'khoá riêng', en: 'private key' };
const SESSION = { vi: 'cookie của phiên', en: 'session cookie' };

const NAMED = String.raw`(?:pass(?:word|wd|phrase|code)|[_-]pass(?![a-z])|\bpass(?==)|pwd|secret|token(?!s|i)|(?:api|access|private|account|encryption|signing)[ _-]?key|credential|mật khẩu|mã truy cập)`;
// The first group that matched is the secret, and it ends the match. Every repeat has a limit, so a very long line takes no longer than its length.
// VI: Nhóm khớp đầu tiên là bí mật, và nó kết thúc đoạn khớp. Mọi phép lặp đều có giới hạn, nên dòng rất dài cũng chỉ tốn theo độ dài của nó.
const SHAPES: [RegExp, Words][] = [
   [/(-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY-----|$))/g, KEY],
   [/\b((?:gh[pousr]_|github_pat_|glpat-|xox[abeoprs]-|shp\w{0,2}_|npm_|hf_|pypi-|SG\.|ya29\.|flowie_(?:api|mcp)_)[\w.-]{8,}|sk[-_][\w-]{16,}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[\w-]{30,}|eyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]+)?)/g, TOKEN],
   [/\bBearer[ \t]{1,8}([\w.~+/=-]{16,})/gi, TOKEN],
   [/\bauthorization["']?[ \t]{0,8}[:=][ \t]{0,8}["']?(?:[A-Za-z]{1,20}[ \t]{1,8})?([^\s"',]{6,})/gi, TOKEN],
   [/:\/\/[^\s:/@]{0,200}:([^\s@/]{1,500})(?=@)/g, ADDRESS],
   [/[?&](?:sig|signature|code|key|access_token)=([^&\s"'#]{8,})/gi, ADDRESS],
   [/(https:\/\/(?:hooks\.slack\.com\/|[\w.-]{1,100}\.webhook\.office\.com\/)[^\s"']+)/g, ADDRESS],
   [/\b(?:set-)?cookie["']?[ \t]{0,8}:[ \t]{0,8}["']?([^\r\n"']{4,})/gi, SESSION],
   [new RegExp(String.raw`--[\w-]{0,40}${NAMED}[ \t]{1,8}["']?([^\s"']+)`, 'gi'), PASSWORD],
   // `name = value`, `"name": "value"`, and a declared type between the two. VI: `name = value`, `"name": "value"`, và cả khi có kiểu khai báo ở giữa.
   [new RegExp(String.raw`${NAMED}[\w.-]{0,40}["'\x60\]\\]{0,3}(?:\??[ \t]{0,8}:[ \t]{0,8}\w{1,40}[ \t]{0,8}(?==))?[ \t]{0,8}[!:=]{1,3}>?[ \t]{0,8}(?:\\?"([^"\r\n]+)|\\?'([^'\r\n]+)|\x60([^\x60\r\n]+)|([^\s"'\x60,;]+))`, 'gi'), PASSWORD],
];
// Values that stand for one, or name its type. VI: Giá trị chỉ đứng thay, hoặc là tên kiểu.
const NONE = /^(?:string|number|boolean|bool|str|int|any|unknown|null|undefined|none|nil|true|false|required|optional|\*+|\.{3}|<[^>]*>?|\{\{?[^}]*\}?\}?|%\w+%|process\.env\b.*|import\.meta\.env\b.*|os\.(?:environ|getenv)\b.*|\[(?:đã|hidden).*)[)\]};,]*$/i;
const VARIABLE = /^\$(?:\{[^}]*\}|\([^)]*\)|[A-Z_][A-Z\d_]*|env:\w+)$/;

type Place = { at: number; end: number; why: Words };
// In order and never one over another: two that touch become one, so no end of either stays in sight. VI: Theo thứ tự và không chồng nhau: hai chỗ chạm nhau thành một, để không phần cuối nào còn lộ.
function joined(places: Place[]) {
   const all: Place[] = [];
   for (const one of places.sort((a, b) => a.at - b.at || b.end - a.end)) {
      const last = all.at(-1);
      if (last && one.at < last.end) last.end = Math.max(last.end, one.end);
      else all.push({ ...one });
   }
   return all;
}
function placesIn(text: string) {
   const found = joined(
      SHAPES.flatMap(([shape, why]) =>
         [...text.matchAll(shape)].flatMap((match) => {
            const value = match.slice(1).find((one) => one !== undefined)!;
            const end = match.index + match[0].length;
            return NONE.test(value) || VARIABLE.test(value) ? [] : [{ at: end - value.length, end, why }];
         })
      )
   );
   // The same value where nothing says what it is, as in the output of a command that was given it. VI: Cũng giá trị đó ở chỗ không có gì nói nó là gì, như trong kết quả của lệnh đã nhận nó.
   for (const [value, why] of new Map(found.map(({ at, end, why }) => [text.slice(at, end), why]))) {
      if (value.length < 8) continue;
      for (let at = text.indexOf(value); at >= 0; at = text.indexOf(value, at + value.length)) found.push({ at, end: at + value.length, why });
   }
   return joined(found);
}

// Each secret once, however often it stands there. VI: Mỗi bí mật một lần, dù nó xuất hiện bao nhiêu chỗ.
export const secretsIn = (text: string): Secret[] => [...new Map(placesIn(text).map(({ at, end, why }) => [text.slice(at, end), why]))].map(([value, why]) => ({ value, why }));

// The text as it will be sent, in pieces: what the review draws and what goes out are both made of these. `open`: the secrets the person chose to send.
// VI: Nội dung đúng như sẽ gửi, chia thành mảnh: phần xem lại và phần gửi đi đều làm từ các mảnh này. `open`: các bí mật người dùng chọn gửi nguyên.
export function piecesOf(text: string, open: readonly string[], mark: string): Piece[] {
   const pieces: Piece[] = [];
   let last = 0;
   for (const { at, end } of placesIn(text)) {
      if (at > last) pieces.push({ text: text.slice(last, at) });
      const value = text.slice(at, end);
      pieces.push(open.includes(value) ? { text: value, secret: 'open' } : { text: mark, secret: 'hidden' });
      last = end;
   }
   if (last < text.length) pieces.push({ text: text.slice(last) });
   return pieces;
}
export const HIDDEN: Words = { vi: '[đã che]', en: '[hidden]' };
// Either mark, in a text that somebody sent. VI: Một trong hai dấu, trong nội dung ai đó đã gửi.
export const HIDDEN_MARK = /(\[đã che\]|\[hidden\])/;

const SEPARATOR = String.raw`(?:\\\\|\\|/)`;
const DRIVE = String.raw`(?:[A-Za-z]:|/mnt/[a-z]|/[a-z])`;
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The way to a home folder says who the person is, so it becomes `~`: this computer's, however a program writes it, then anybody's under Users.
// VI: Đường dẫn tới thư mục nhà cho biết người đó là ai, nên thành `~`: của máy này, dù chương trình viết kiểu nào, rồi của bất kỳ ai nằm trong Users.
export function homeless(text: string, home: string) {
   const windows = /^([A-Za-z]):[\\/]/.exec(home);
   const parts = home.split(/[\\/]+/).filter(Boolean).slice(windows ? 1 : 0).map(escaped);
   const own = parts.length ? new RegExp(`${windows ? `(?:${windows[1]}:|/mnt/${windows[1]}|/${windows[1]})` : '(?<![\\w.~-])'}${SEPARATOR}${parts.join(SEPARATOR)}(?![\\w-])`, windows ? 'gi' : 'g') : undefined;
   return (own ? text.replace(own, '~') : text).replace(
      // A name with a space ends only where the path goes on. VI: Tên có dấu cách chỉ kết thúc ở chỗ đường dẫn đi tiếp.
      new RegExp(String.raw`(?:(?<![\w])${DRIVE}|(?<![\w.~/\\-]))${SEPARATOR}Users${SEPARATOR}(?:[^\\/:*?"'<>|\r\n]{1,60}(?=[\\/])|[^\\/\s:*?"'<>|]{1,60})`, 'g'),
      '~'
   );
}

// A plain name for a file, which the server would otherwise fill with "_". VI: Tên tệp đơn giản, nếu không thì máy chủ sẽ thay chữ bằng "_".
export const fileNameOf = (name: string, ending = '') =>
   (name.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\w.-]+/g, '-').slice(0, 80).replace(/^[-.]+|[-.]+$/g, '') || 'flowie') + ending;
