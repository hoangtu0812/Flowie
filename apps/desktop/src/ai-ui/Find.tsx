// The find box of a tab (DTD-2013), at the top right of its pane. A terminal is searched by xterm's own search addon; chat,
// file and diff tabs by the browser's highlights over their text, so nothing in them is redrawn. A chat is searched in the
// messages it has loaded.
// VI: Ô tìm của một tab (DTD-2013), ở góc phải trên của khung. Terminal do addon tìm kiếm của xterm tìm; tab chat, file và
// VI: diff dùng highlight của trình duyệt trên chữ của chúng, nên không vẽ lại gì bên trong. Chat được tìm trong các tin đã nạp.
import type { SearchAddon } from '@xterm/addon-search';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { plain } from '../ai/people-text';
import { useApp, useSay } from './store';
import { cn, IconButton, Leave } from './ui';

// The search of each terminal tab, by tab id. VI: Phần tìm kiếm của mỗi tab terminal, theo id tab.
export const terminalSearch = new Map<string, SearchAddon>();
const MOST = 2000;

// The places of `query` in the text under `root`, across the coloured pieces of a line but never across two lines or blocks.
// VI: Các chỗ có `query` trong chữ dưới `root`, qua được các mảnh màu của một dòng nhưng không qua hai dòng hay hai khối.
// `loose`: accents do not count, as in the search of the server. VI: `loose`: không phân biệt dấu, như phần tìm kiếm của máy chủ.
export function places(root: Element, query: string, loose = false): Range[] {
   const starts: number[] = [];
   const nodes: Text[] = [];
   const blocks = new Map<Element, Element>();
   const blockOf = (element: Element): Element => {
      const known = blocks.get(element);
      if (known) return known;
      const block = element === root || !getComputedStyle(element).display.startsWith('inline') ? element : blockOf(element.parentElement!);
      blocks.set(element, block);
      return block;
   };
   const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) =>
      node instanceof Element
         ? node.matches('.select-none, svg, style, textarea') || !node.checkVisibility({ visibilityProperty: true })
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_SKIP
         : NodeFilter.FILTER_ACCEPT
   );
   let text = '';
   let last: Element | undefined;
   for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const block = blockOf(node.parentElement!);
      if (last && block !== last) text += '\n';
      last = block;
      starts.push(text.length);
      nodes.push(node);
      text += node.data;
   }
   const found: Range[] = [];
   const wanted = new RegExp((loose ? plain(query) : query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
   let at = 0;
   const place = (offset: number, end: boolean) => {
      while (at + 1 < starts.length && (end ? starts[at + 1] < offset : starts[at + 1] <= offset)) at++;
      return [nodes[at], Math.min(offset - starts[at], nodes[at].length)] as const;
   };
   // A script whose letters fall apart would move every place after it. VI: Chữ viết bị tách rời khi bỏ dấu sẽ làm lệch mọi chỗ phía sau.
   const read = loose && plain(text).length === text.length ? plain(text) : text;
   for (const match of read.matchAll(wanted)) {
      const range = new Range();
      range.setStart(...place(match.index, false));
      range.setEnd(...place(match.index + match[0].length, true));
      found.push(range);
      if (found.length === MOST) break;
   }
   return found;
}

function show(range: Range, root: Element) {
   let box = range.startContainer.parentElement;
   while (box && box !== root && !(/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) box = box.parentElement;
   if (!box) return;
   const here = range.getBoundingClientRect();
   const view = box.getBoundingClientRect();
   if (here.top < view.top || here.bottom > view.bottom) box.scrollTop += here.top - view.top - box.clientHeight / 2;
   if (here.left < view.left || here.right > view.right) box.scrollLeft += here.left - view.left - box.clientWidth / 2;
}

export function FindBox() {
   const finding = useApp((state) => state.finding);
   return finding ? <Find key={finding.tabId} tabId={finding.tabId} asked={finding.asked} /> : null;
}

function Find({ tabId, asked }: { tabId: string; asked: number }) {
   const say = useSay();
   const dark = useApp((state) => state.dark);
   const [query, setQuery] = useState('');
   const [count, setCount] = useState({ at: -1, all: 0 });
   const input = useRef<HTMLInputElement>(null);
   const ranges = useRef<Range[]>([]);
   const terminal = terminalSearch.get(tabId);
   const pane = () => document.querySelector(`[data-pane="${CSS.escape(tabId)}"]`);

   useEffect(() => {
      input.current?.focus();
      input.current?.select();
   }, [asked]);

   const looks = {
      decorations: dark
         ? { matchBackground: '#5c4a12', matchOverviewRuler: '#5c4a12', activeMatchBackground: '#a35b00', activeMatchColorOverviewRuler: '#a35b00' }
         : { matchBackground: '#ffe08a', matchOverviewRuler: '#ffe08a', activeMatchBackground: '#ff9f43', activeMatchColorOverviewRuler: '#ff9f43' },
   };
   const mark = (at: number, move: boolean) => {
      const all = ranges.current;
      CSS.highlights.set('find', new Highlight(...all));
      CSS.highlights.set('find-now', new Highlight(...all.slice(at, at + 1)));
      setCount({ at: all.length ? at : -1, all: all.length });
      const root = pane();
      if (move && all[at] && root) show(all[at], root);
   };

   useEffect(() => {
      if (!terminal) return;
      const heard = terminal.onDidChangeResults(({ resultIndex, resultCount }) => setCount({ at: resultIndex, all: resultCount }));
      return () => {
         heard.dispose();
         terminal.clearDecorations();
      };
   }, [terminal]);

   useEffect(() => {
      if (terminal) {
         if (query) terminal.findNext(query, { ...looks, incremental: true });
         else {
            terminal.clearDecorations();
            setCount({ at: -1, all: 0 });
         }
         return;
      }
      const root = pane()?.querySelector('[data-find]');
      if (!root) return;
      let at = 0;
      const look = (first: boolean) => {
         // What is drawn again keeps the place the person was at. VI: Vẽ lại thì vẫn giữ chỗ người dùng đang xem.
         at = first ? 0 : Math.max(0, Number(input.current?.dataset.at ?? 0));
         ranges.current = query ? places(root, query) : [];
         if (first && query) {
            // Starts from what is in sight. VI: Bắt đầu từ chỗ đang thấy.
            const top = root.getBoundingClientRect().top;
            at = Math.max(0, ranges.current.findIndex((range) => range.getBoundingClientRect().top >= top));
         }
         mark(Math.min(at, Math.max(0, ranges.current.length - 1)), first);
      };
      look(true);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const watch = new MutationObserver(() => {
         timer ??= setTimeout(() => {
            timer = undefined;
            look(false);
         }, 250);
      });
      watch.observe(root, { childList: true, characterData: true, subtree: true });
      return () => {
         watch.disconnect();
         clearTimeout(timer);
         CSS.highlights.delete('find');
         CSS.highlights.delete('find-now');
      };
   }, [query, terminal, tabId]);

   const step = (by: 1 | -1) => {
      if (!query) return;
      if (terminal) return void (by === 1 ? terminal.findNext(query, looks) : terminal.findPrevious(query, looks));
      const all = ranges.current.length;
      if (all) mark((count.at + by + all) % all, true);
   };
   const close = () => {
      useApp.setState({ finding: undefined });
      // The keys go back to what was searched. VI: Bàn phím trở lại nơi vừa tìm.
      pane()?.querySelector<HTMLElement>('.xterm-helper-textarea, textarea')?.focus({ preventScroll: true });
   };
   return (
      <div
         role="search"
         className={cn('pop-in glass absolute right-4 z-20 flex h-9 items-center gap-0.5 rounded-lg border border-border pr-1 pl-2.5 text-[13px]', terminal ? 'top-2' : 'top-10')}
         onKeyDown={(event) => {
            if (event.key === 'Escape') close();
            else if (event.key === 'Enter' && event.target === input.current) step(event.shiftKey ? -1 : 1);
            else return;
            event.preventDefault();
            event.stopPropagation();
         }}
      >
         <input
            ref={input}
            // Not controlled: a render still pending as a letter arrives (a new count) would write the old text over it.
            // VI: Không điều khiển từ React: lần vẽ còn đang chờ khi chữ vừa tới (số đếm mới) sẽ ghi chữ cũ đè lên nó.
            data-at={count.at}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={say({ vi: 'Tìm trong tab này', en: 'Find in this tab' })}
            placeholder={say({ vi: 'Tìm', en: 'Find' })}
            className="w-44 bg-transparent outline-none"
         />
         <span aria-live="polite" className="min-w-12 px-1 text-right text-muted-foreground tabular-nums">
            {query && (count.all ? `${count.at < 0 ? '–' : count.at + 1} / ${count.all}${!terminal && count.all === MOST ? '+' : ''}` : '0 / 0')}
         </span>
         <IconButton label={say({ vi: 'Chỗ trước (Shift Enter)', en: 'Previous (Shift Enter)' })} className="size-6" disabled={!count.all} onClick={() => step(-1)}>
            <ChevronUp />
         </IconButton>
         <IconButton label={say({ vi: 'Chỗ sau (Enter)', en: 'Next (Enter)' })} className="size-6" disabled={!count.all} onClick={() => step(1)}>
            <ChevronDown />
         </IconButton>
         <IconButton label={say({ vi: 'Đóng ô tìm', en: 'Close find' })} className="size-6" onClick={close}>
            <X />
         </IconButton>
         <Leave />
      </div>
   );
}
