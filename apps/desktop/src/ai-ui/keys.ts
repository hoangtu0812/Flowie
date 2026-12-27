// The app's shortcuts as this computer writes them, and whose keys they are while a terminal has the focus.
// VI: Phím tắt của app theo cách viết của máy này, và phím thuộc về ai khi terminal đang có focus.
export const MAC = navigator.userAgent.includes('Macintosh');
export const hotkey = (keys: string) => (MAC ? keys.replaceAll('Ctrl', '⌘').replaceAll('Shift', '⇧') : keys);

export type Shortcut = 'palette' | 'find' | 'search' | 'reopen' | 'waiting' | 'allow' | 'deny' | 'sidebar' | 'right' | 'worktree' | 'overview';
type Pressed = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

// Back and Forward in a file tile, as the computer's own programs have them; on macOS ⌥ with an arrow moves by word.
// VI: Lùi và Tới trong ô file, như các chương trình của máy; trên macOS ⌥ cùng mũi tên là di chuyển theo từ.
export const TURN_KEYS = MAC ? { back: '⌘[', ahead: '⌘]' } : { back: 'Alt ←', ahead: 'Alt →' };
export function turnOf({ key, ctrlKey, metaKey, shiftKey, altKey }: Pressed, mac = MAC): 'back' | 'ahead' | undefined {
   if (shiftKey || ctrlKey || (mac ? altKey || !metaKey : metaKey || !altKey)) return undefined;
   return key === (mac ? '[' : 'ArrowLeft') ? 'back' : key === (mac ? ']' : 'ArrowRight') ? 'ahead' : undefined;
}

// In a terminal Ctrl with a letter belongs to the shell (Ctrl B, L, N, K, F), so there the app keeps ⌘ on macOS and
// Ctrl Shift elsewhere; Ctrl Shift F then finds in that terminal, as Windows Terminal does.
// VI: Trong terminal, Ctrl cùng một chữ thuộc về shell (Ctrl B, L, N, K, F), nên ở đó app chỉ giữ ⌘ trên macOS và Ctrl
// VI: Shift ở nơi khác; Ctrl Shift F khi đó tìm trong terminal ấy, như Windows Terminal.
export function shortcutOf(event: Pressed, inTerminal: boolean, mac = MAC): Shortcut | undefined {
   if (event.altKey || !(event.ctrlKey || event.metaKey)) return;
   if (inTerminal && (mac ? !event.metaKey : !event.shiftKey)) return;
   // On macOS Ctrl K and Ctrl F edit text in any box. VI: Trên macOS Ctrl K và Ctrl F là phím soạn chữ trong mọi ô nhập.
   const own = mac ? event.metaKey : event.ctrlKey;
   const key = event.key.toLowerCase();
   if (event.shiftKey) {
      if (key === 't') return 'reopen';
      if (key === 'a') return 'waiting';
      if (key === 'y' && own) return 'allow';
      if (key === 'n' && own) return 'deny';
      if (key === 'o' && own) return 'overview';
      if (key === 'f' && own) return inTerminal && !mac ? 'find' : 'search';
      if (key === 'k' && own && inTerminal && !mac) return 'palette';
      return;
   }
   if (key === 'b') return 'sidebar';
   if (key === 'l') return 'right';
   if (key === 'n') return 'worktree';
   if (key === 'k' && own) return 'palette';
   if (key === 'f' && own) return 'find';
}
