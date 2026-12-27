// What a key of the terminal's key row sends, with Ctrl, Alt or Shift held as xterm encodes them. `app` is the terminal's
// application cursor mode, which vim and less turn on: a bare arrow is then sent another way.
// VI: Một phím trong hàng phím của terminal gửi gì, kèm Ctrl, Alt hay Shift đang giữ, theo cách mã hoá của xterm. `app` là
// VI: chế độ con trỏ ứng dụng của terminal, do vim và less bật: khi đó mũi tên không kèm phím nào được gửi theo cách khác.
export type Held = { ctrl?: boolean; alt?: boolean; shift?: boolean };

const CURSOR: Record<string, string> = { Up: 'A', Down: 'B', Right: 'C', Left: 'D', Home: 'H', End: 'F' };
const PAGE: Record<string, string> = { PgUp: '5', PgDn: '6', Delete: '3' };

export function press(key: string, { ctrl, alt, shift }: Held = {}, app = false): string {
   const held = 1 + (shift ? 1 : 0) + (alt ? 2 : 0) + (ctrl ? 4 : 0);
   if (CURSOR[key]) return held > 1 ? `\x1b[1;${held}${CURSOR[key]}` : `\x1b${app ? 'O' : '['}${CURSOR[key]}`;
   if (PAGE[key]) return held > 1 ? `\x1b[${PAGE[key]};${held}~` : `\x1b[${PAGE[key]}~`;
   if (key === 'Tab') return shift ? '\x1b[Z' : '\t';
   if (key === 'Esc') return '\x1b';
   // Ctrl makes a control character of a letter, a space and @ [ \ ] ^ _; any other character stays itself.
   // VI: Ctrl biến chữ cái, dấu cách và @ [ \ ] ^ _ thành ký tự điều khiển; ký tự khác giữ nguyên.
   const char = ctrl && /^[a-z@[\\\]^_ ]$/i.test(key) ? String.fromCharCode(key.toUpperCase().charCodeAt(0) & 31) : key;
   return alt ? `\x1b${char}` : char;
}

// What makes the terminal's line follow a box whose letters go at once: a delete for each letter that is no longer there, then
// the new ones. A Vietnamese keyboard rewrites the word being typed ("tie" becomes "tiế"), so more than the last letter may change.
// VI: Những gì gửi đi để dòng lệnh của terminal đi theo một ô gửi chữ ngay: một phím xoá cho mỗi chữ không còn nữa, rồi các chữ mới. Bàn
// VI: phím tiếng Việt viết lại từ đang gõ ("tie" thành "tiế"), nên có thể thay đổi nhiều hơn chữ cuối.
export function retyped(before: string, after: string) {
   const [old, now] = [before, after].map((words) => [...words.normalize('NFC')]);
   let same = 0;
   while (same < old.length && same < now.length && old[same] === now[same]) same += 1;
   return '\x7f'.repeat(old.length - same) + now.slice(same).join('');
}

// The one character just typed into a box, if the change is only that. VI: Ký tự vừa gõ thêm vào ô, nếu thay đổi chỉ có vậy.
export function typedChar(before: string, after: string) {
   if (after.length !== before.length + 1) return undefined;
   let at = 0;
   while (at < before.length && before[at] === after[at]) at += 1;
   return before.slice(at) === after.slice(at + 1) ? after[at] : undefined;
}
