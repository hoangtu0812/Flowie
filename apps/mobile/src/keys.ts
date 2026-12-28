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

// One step of typing into a terminal with a real keyboard: the words its box holds now, or a key the box has no use for (flowie-keys). The box
// is never emptied by such a key: the input method may still be giving back a letter, which would get lost or bring the old word along.
// What it holds is only what the next words are compared with. Backspace comes as a key only while the box is empty.
// VI: Một bước gõ vào terminal bằng bàn phím thật: chữ mà ô nhập đang giữ, hoặc một phím ô không dùng tới (flowie-keys). Phím như vậy không bao
// VI: giờ làm trống ô: bộ gõ có thể còn đang trả lại một chữ, chữ đó sẽ mất hoặc kéo theo từ cũ. Thứ ô đang giữ chỉ để so với chữ kế tiếp.
// VI: Backspace chỉ tới như một phím khi ô đang trống.
export type Step = { text: string } | (Held & { key: string });
export function follow(was: string, step: Step, app = false): { was: string; send: string } {
   if ('text' in step) return { was: step.text, send: retyped(was, step.text) };
   const { key, ctrl, alt, shift } = step;
   const send = () => {
      if (key === 'Enter' && !ctrl && !alt) return shift ? '\n' : '\r';
      if (key === 'Backspace') return alt ? '\x1b\x7f' : ctrl ? '\x17' : '\x7f';
      return press(key, { ctrl, alt, shift: shift && key.length > 1 }, app);
   };
   return { was, send: send() };
}

// What a shortcut does to the caret as it is pressed: `stays` in the box it is in, `left` for a tile or the search, whose box then asks for it,
// `covered` by a sheet, `own` back to the box of the tile that is chosen already. A tile that is not there changes nothing.
// VI: Phím tắt làm gì với con trỏ ngay khi được bấm: `stays` là ở yên trong ô đang gõ, `left` là rời đi để sang ô khác hoặc ô tìm, rồi ô nhập ở đó sẽ xin
// VI: con trỏ, `covered` là bị một bảng che, `own` là về lại ô nhập của ô đang được chọn. Ô không tồn tại thì không có gì thay đổi.
export function caretAfter(shortcut: string, at: number, tiles: number) {
   if (shortcut === 'needs' || shortcut === 'keys') return 'covered';
   if (shortcut === 'find') return 'left';
   const to = Number(shortcut) - 1;
   return to === at ? 'own' : to >= 0 && to < tiles ? 'left' : 'stays';
}

// The one character just typed into a box, if the change is only that. VI: Ký tự vừa gõ thêm vào ô, nếu thay đổi chỉ có vậy.
export function typedChar(before: string, after: string) {
   if (after.length !== before.length + 1) return undefined;
   let at = 0;
   while (at < before.length && before[at] === after[at]) at += 1;
   return before.slice(at) === after.slice(at + 1) ? after[at] : undefined;
}
