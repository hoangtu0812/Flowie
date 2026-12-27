// Choosing a theme by looking at it (DTD-2156): moving over the list colours the whole window at once, Enter or a press keeps the theme,
// Escape or a press outside gives the old one back. Nothing is written until it is kept. The files of a theme are in Settings.
// VI: Chọn theme bằng cách nhìn (DTD-2156): đi trong danh sách là cả cửa sổ đổi màu ngay, Enter hoặc bấm để giữ, Esc hoặc bấm ra ngoài thì
// VI: trả lại theme cũ. Chưa giữ thì chưa ghi gì. Phần file của theme nằm trong Settings.
import { useCallback, useEffect, useRef, useState } from 'react';
import { paneVars, type Theme, type ThemeBase, type ThemeEntry } from '../ai/theme-format';
import { api } from './api';
import { plain } from './palette-match';
import { showProblem, useApp, useSay } from './store';
import { keepTheme, previewTheme, systemDark, themeInUse } from './theme';
import { cn, Dialog } from './ui';

// The names of Flowie's own themes that are words, not brands. VI: Tên các theme của riêng Flowie mà là chữ thường, không phải nhãn hiệu.
const NAMES: Record<string, { vi: string; en: string }> = {
   'deep-night': { vi: 'Đêm sâu', en: 'Deep Night' },
   'blue-steel': { vi: 'Thép xanh', en: 'Blue Steel' },
};
export const nameOf = ({ id, label, source }: ThemeEntry) => (source === 'built-in' && NAMES[id]) || { vi: label, en: label };

type Row = { id: string; name: string; base: ThemeBase; theme: Theme | null };

// The app in small, drawn with the theme's own colours. VI: App thu nhỏ, vẽ bằng màu của chính theme.
function Thumb({ base, theme }: Row) {
   return (
      <span aria-hidden className={cn(base, 'theme-thumb')} style={theme ? paneVars(theme) : undefined}>
         <span><i /><i /></span>
         <span><i /><i /><i /></span>
         <span><i /><i /><i /></span>
      </span>
   );
}

export function ThemePicker() {
   const open = useApp((state) => state.themes);
   return open ? <Picker /> : null;
}

function Picker() {
   const say = useSay();
   const [entries, setEntries] = useState<ThemeEntry[]>([]);
   const [query, setQuery] = useState('');
   const [base, setBase] = useState<ThemeBase>();
   const [at, setAt] = useState(0);
   const input = useRef<HTMLInputElement>(null);
   const list = useRef<HTMLUListElement>(null);
   const used = useRef(themeInUse()?.id ?? '');

   const system: Row = { id: '', name: say({ vi: 'Theo hệ thống', en: 'Follow the system' }), base: systemDark() ? 'dark' : 'light', theme: null };
   const all = [system, ...entries.flatMap((entry): Row[] => (entry.theme ? [{ id: entry.id, name: say(nameOf(entry)), base: entry.base, theme: entry.theme }] : []))];
   const matching = (words: string, only?: ThemeBase) => all.filter((row) => plain(row.name).includes(plain(words.trim())) && (!only || row.base === only));
   const rows = matching(query, base);

   useEffect(() => {
      void api.themes.list().then((found) => {
         setEntries(found);
         setAt(Math.max(0, found.filter(({ theme }) => theme).findIndex(({ id }) => id === used.current) + 1));
      }, showProblem);
      // Closed in any other way than by choosing. VI: Đóng bằng cách nào khác ngoài việc chọn.
      return () => previewTheme(undefined);
   }, []);
   useEffect(() => {
      list.current!.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
   }, [at, entries, query, base]);

   const look = (row: Row | undefined, index: number) => {
      setAt(index);
      if (row) previewTheme(row.id === used.current ? themeInUse() : row.theme);
   };
   const close = useCallback(() => useApp.setState({ themes: undefined }), []);
   const keep = (row?: Row) => {
      if (row && row.id !== used.current) void keepTheme(row.theme);
      close();
   };
   const filter = (only?: ThemeBase) => {
      setBase(only);
      look(matching(query, only)[0], 0);
      input.current!.focus();
   };
   const kbd = 'mr-[5px] font-mono text-foreground';
   return (
      <Dialog open onClose={close} width="w-[500px] max-w-[calc(100vw-24px)]" bare clear>
         <input
            ref={input}
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls="themes-list"
            aria-activedescendant={rows.length ? `themes-${at}` : undefined}
            aria-label={say({ vi: 'Tìm theme', en: 'Find a theme' })}
            placeholder={say({ vi: 'Tìm theme', en: 'Find a theme' })}
            // Not controlled, as in the palette. VI: Không điều khiển từ React, như bảng lệnh.
            onChange={(event) => {
               setQuery(event.target.value);
               look(matching(event.target.value, base)[0], 0);
            }}
            onKeyDown={(event) => {
               const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
               if (by && rows.length) {
                  const next = (at + by + rows.length) % rows.length;
                  look(rows[next], next);
               } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) keep(rows[at]);
               else if (!by) return;
               event.preventDefault();
            }}
            className="h-[50px] w-full shrink-0 bg-transparent px-[18px] text-[15px] outline-none"
         />
         <div className="flex shrink-0 gap-[3px] border-b border-border px-3 pb-[9px]">
            {([[undefined, say({ vi: 'Tất cả', en: 'All' })], ['light', say({ vi: 'Sáng', en: 'Light' })], ['dark', say({ vi: 'Tối', en: 'Dark' })]] as const).map(([only, name]) => (
               <button
                  key={name}
                  type="button"
                  aria-pressed={base === only}
                  onClick={() => filter(only)}
                  className={cn('h-[27px] rounded-[7px] px-[11px] text-[13px]', base === only ? 'bg-foreground/11 text-foreground' : 'text-muted-foreground hover:text-foreground')}
               >
                  {name}
               </button>
            ))}
         </div>
         <ul ref={list} id="themes-list" role="listbox" aria-label="Theme" className="max-h-[min(400px,46vh)] overflow-auto p-[7px] [scrollbar-width:thin]">
            {rows.map((row, index) => (
               <li
                  key={row.id}
                  id={`themes-${index}`}
                  role="option"
                  aria-selected={index === at}
                  data-theme-option={row.id}
                  // The list also scrolls under a pointer that rests, which chooses nothing. VI: Danh sách cũng cuộn dưới con trỏ đang đứng yên, lúc đó không chọn gì.
                  onPointerMove={({ nativeEvent }) => index !== at && (nativeEvent.movementX || nativeEvent.movementY) && look(row, index)}
                  onClick={() => keep(row)}
                  className={cn('flex cursor-pointer items-center gap-[13px] rounded-[10px] px-[9px] py-1.5 text-[13.5px]', index === at && 'bg-foreground/9')}
               >
                  <Thumb {...row} />
                  <span className="min-w-0 truncate">{row.name}</span>
                  {row.id === used.current && <small className="ml-auto shrink-0 text-xs text-muted-foreground">{say({ vi: 'đang dùng', en: 'in use' })}</small>}
               </li>
            ))}
            {!rows.length && <li className="p-3.5 text-[13px] text-muted-foreground">{say({ vi: 'Không có theme nào khớp', en: 'No theme matches' })}</li>}
         </ul>
         <div className="flex shrink-0 gap-4 border-t border-border px-4 py-[9px] text-xs text-muted-foreground">
            <span><kbd className={kbd}>↑↓</kbd>{say({ vi: 'xem thử', en: 'preview' })}</span>
            <span><kbd className={kbd}>Enter</kbd>{say({ vi: 'dùng', en: 'keep' })}</span>
            <span><kbd className={kbd}>Esc</kbd>{say({ vi: 'trả lại theme cũ', en: 'restore' })}</span>
         </div>
      </Dialog>
   );
}
