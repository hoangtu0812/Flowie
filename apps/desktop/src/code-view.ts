import type { Change, Diff } from './changes';
import { call, language, make, nameOf, say, visible } from './pane-page';
import type { Place } from './places';
import { agentOf, giveNote } from './terminals';

type Line = { text: string; kind?: 'added' | 'removed' | 'place'; number?: number; old?: boolean };

// Reads the line numbers out of a diff. VI: Đọc số dòng từ diff.
function numbered(lines: string[]): Line[] {
   let [old, now] = [0, 0];
   return lines.map((text) => {
      const start = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(text);
      if (start) {
         [old, now] = [Number(start[1]), Number(start[2])];
         return { text, kind: 'place' };
      }
      if (text[0] === '-') return { text, kind: 'removed', number: old++, old: true };
      if (text[0] === '\\') return { text, kind: 'place' };
      if (text[0] === '+') return { text, kind: 'added', number: now++ };
      old++;
      return { text, number: now++ };
   });
}

const reload = new WeakMap<HTMLElement, () => void>();

function openCode(
   place: Place,
   key: string,
   name: string,
   label: string,
   read: () => Promise<{ value?: Diff; error?: Parameters<typeof words>[1] }>,
   isDiff: boolean
) {
   place.open(key, () => {
      const body = make('div', { className: 'code', tabIndex: -1 });
      const load = async () => {
         // A note being written stays where it is. VI: Ghi chú đang viết thì giữ nguyên tại chỗ.
         if (body.querySelector('.note')) return;
         const { value, error } = await read();
         const { scrollTop, scrollLeft } = body;
         const lines = isDiff
            ? numbered(value?.lines ?? [])
            : (value?.lines ?? []).map((text, index) => ({ text, number: index + 1 }));
         const said = words(value, error, isDiff);
         body.replaceChildren(
            ...(lines.length ? [draw(lines, place, name)] : []),
            ...(said ? [make('p', {}, said)] : [])
         );
         body.scrollTo(scrollLeft, scrollTop);
      };
      reload.set(body, load);
      return { label: make('span', { title: name }, label), body, shown: () => void load() };
   });
}

export const openDiff = (place: Place, all: boolean, file: Change) =>
   openCode(
      place,
      `diff:${all}:${file.status}:${file.name}`,
      file.name,
      `${visible(nameOf(file.name))} (diff)`,
      () => call<Diff>('diff', place.path, all, file),
      true
   );

export const openFile = (place: Place, name: string) =>
   openCode(
      place,
      `file:${name}`,
      name,
      visible(nameOf(name)),
      () => call<Diff>('file', place.path, name),
      false
   );

// An agent may have changed what is on the screen. VI: Agent có thể đã đổi thứ đang hiện trên màn hình.
export function reloadCode(place?: Place) {
   for (const { body } of place?.seen() ?? []) reload.get(body)?.();
}

function words(
   value: Diff | undefined,
   error: { vi?: string; en?: string; detail?: string } | undefined,
   isDiff: boolean
) {
   if (error) return error.detail ?? say({ vi: error.vi!, en: error.en! });
   if (value?.binary) {
      return say({
         vi: 'File nhị phân, không có nội dung để xem.',
         en: 'A binary file: nothing to read.',
      });
   }
   if (value?.cut) {
      return say({
         vi: 'File quá lớn nên chỉ hiện một phần. Mở thư mục để xem hết.',
         en: 'Too large, so only a part is shown. Open the folder to see it all.',
      });
   }
   if (isDiff && !value?.lines.length) {
      return say({ vi: 'Không có dòng nào thay đổi.', en: 'No line has changed.' });
   }
}

function draw(lines: Line[], place: Place, name: string) {
   const rows = lines.map(({ text, kind, number, old }) => {
      const row = make('div', { className: `line ${kind ?? ''}` });
      const label = document.createElement(number ? 'button' : 'span');
      label.textContent = number ? `${number}` : '';
      if (number) {
         label.tabIndex = -1;
         Object.assign(label.dataset, { line: number, ...(old && { old: 1 }) });
      }
      row.append(label, make('code', {}, visible(text) || ' '));
      return row;
   });
   const list = make('div', { className: 'lines' }, ...rows);
   const buttons = () => [...list.querySelectorAll<HTMLElement>('[data-line]')];
   const first = list.querySelector<HTMLElement>('[data-line]');
   if (first) first.tabIndex = 0;
   list.addEventListener('keydown', (event) => {
      const button = (event.target as Element).closest<HTMLElement>('[data-line]');
      const way = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (!button || !way) return;
      event.preventDefault();
      const all = buttons();
      all[all.indexOf(button) + way]?.focus();
   });
   list.addEventListener('click', ({ target }) => {
      const button = (target as Element).closest<HTMLElement>('[data-line]');
      if (button) openNote(button, place, name);
   });
   return list;
}

function openNote(button: HTMLElement, place: Place, name: string) {
   const row = button.parentElement!;
   row.parentElement!.querySelector('.note')?.remove();
   const problem = make('p', { role: 'alert', hidden: true });
   const text = make('textarea', { rows: 2, required: true });
   text.ariaLabel = language() === 'en' ? 'Note' : 'Ghi chú';
   const cancel = make('button', { type: 'button' }, say({ vi: 'Huỷ', en: 'Cancel' }));
   const agent = agentOf(place.path)?.name ?? 'agent';
   const note = make(
      'form',
      { className: 'note' },
      make('strong', {}, say({ vi: 'Ghi chú cho agent', en: 'Note for the agent' })),
      text,
      problem,
      make(
         'div',
         { className: 'row' },
         make(
            'button',
            { className: 'main' },
            say({ vi: `Đưa vào ${agent}`, en: `Add to ${agent}` })
         ),
         cancel
      )
   );
   const close = () => {
      note.remove();
      button.focus();
   };
   cancel.addEventListener('click', close);
   note.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') close();
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) note.requestSubmit();
   });
   note.addEventListener('submit', (event) => {
      event.preventDefault();
      const { line, old } = button.dataset;
      const where =
         language() === 'en'
            ? `${old ? 'removed line' : 'line'} ${line}`
            : `${old ? 'dòng đã xoá' : 'dòng'} ${line}`;
      // On one line: a shell would run every line but the last.
      // VI: Nằm trên một dòng: shell sẽ chạy mọi dòng trừ dòng cuối.
      const said = text.value.trim().replace(/\s+/g, ' ');
      const refused = giveNote(place.path, visible(`${name}, ${where}: ${said}`));
      if (!refused) return note.remove();
      problem.replaceChildren(say(refused));
      problem.hidden = false;
   });
   row.after(note);
   text.focus();
}
