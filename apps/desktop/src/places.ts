import { agentMark, make, named, onDivide, say } from './pane-page';

const SMALLEST = 120;

export type Tab = {
   key: string;
   handle: HTMLElement;
   body: HTMLElement;
   shown?: () => void;
   mayClose?: () => boolean;
   closed?: () => void;
};
type Direction = 'row' | 'column';

const LAUNCH = [
   ['claude', 'Claude Code'],
   ['codex', 'Codex'],
   ['', 'Terminal'],
];

/**
 * What is open in one workspace: groups of tabs, side by side or above each other. The page itself
 * holds the arrangement, so there is no second copy of it to keep right.
 * VI: Những gì đang mở trong một workspace: các nhóm tab, cạnh nhau hoặc trên dưới. Chính trang giữ cách
 * VI: sắp xếp, nên không có bản thứ hai phải giữ cho khớp.
 */
export class Place {
   readonly root = make('div', { className: 'split place', data: { direction: 'row' } });
   private readonly tabs = new Map<HTMLElement, Tab>();
   private group: HTMLElement;
   private dragged?: Tab;

   /**
    * `key` names the session (or, for a branch folder made before sessions, its folder); `path` is the
    * folder it runs in. `session` holds the other folders, the model and the task, when there are any.
    * VI: `key` gọi tên phiên (hoặc, với thư mục nhánh tạo trước khi có phiên, chính thư mục đó); `path` là
    * VI: thư mục nó chạy. `session` giữ các thư mục khác, model và task, nếu có.
    */
   constructor(
      readonly key: string,
      readonly path: string,
      private readonly launch: (agent: string) => void,
      readonly session?: { folders: string[]; model?: string; task?: string }
   ) {
      this.group = this.createGroup();
      this.root.append(this.group);
      const follow = ({ target }: Event) => {
         const group = (target as Element).closest<HTMLElement>('.group');
         if (group) this.group = group;
      };
      this.root.addEventListener('focusin', follow);
      this.root.addEventListener('pointerdown', follow, true);
   }

   // Opens the tab where the person last was, or goes to the one that is already there.
   // VI: Mở tab ở nơi người dùng vừa dùng, hoặc chuyển tới tab đã có sẵn.
   // `show` false puts the tab behind the others, as a terminal shown again after a restart.
   // VI: `show` là false thì tab nằm sau các tab khác, như terminal được hiện lại sau khi mở lại app.
   open(
      key: string,
      create: () => Omit<Tab, 'key' | 'handle'> & { label: Node | string },
      show = true
   ) {
      const known = this.find(key);
      if (known) return this.activate(known);
      const { label, ...parts } = create();
      const close = named(make('button', { className: 'icon' }, '×'), {
         vi: 'Đóng tab',
         en: 'Close the tab',
      });
      const handle = make(
         'div',
         { className: 'tab', draggable: true },
         make('button', {}, label),
         close
      );
      const tab = { key, handle, ...parts };
      handle.firstElementChild!.addEventListener('click', () => this.activate(tab));
      close.addEventListener('click', () => this.close(tab));
      handle.addEventListener('auxclick', ({ button }) => button === 1 && this.close(tab));
      handle.addEventListener('dragstart', (event) => {
         this.dragged = tab;
         event.dataTransfer!.setData('text/plain', '');
      });
      handle.addEventListener('dragend', () => (this.dragged = undefined));
      this.tabs.set(handle, tab);
      const before = [...this.tabs.values()].find(
         (other) =>
            other !== tab && !other.body.hidden && other.handle.closest('.group') === this.group
      );
      this.put(tab, this.group);
      if (show || !before) this.activate(tab);
      else this.activate(before);
   }

   find(key: string) {
      return [...this.tabs.values()].find((tab) => tab.key === key);
   }

   activate(tab: Tab) {
      const group = tab.handle.closest<HTMLElement>('.group')!;
      this.show(group, tab);
      this.group = group;
      tab.shown?.();
   }

   // Every tab a person can see now. VI: Mọi tab người dùng đang nhìn thấy.
   seen() {
      return [...this.tabs.values()].filter(({ body }) => !body.hidden);
   }

   close(tab: Tab) {
      if (tab.mayClose && !tab.mayClose()) return;
      const group = tab.handle.closest<HTMLElement>('.group')!;
      const beside = (tab.handle.nextElementSibling ??
         tab.handle.previousElementSibling) as HTMLElement | null;
      const wasSeen = !tab.body.hidden;
      tab.handle.remove();
      tab.body.remove();
      this.tabs.delete(tab.handle);
      tab.closed?.();
      if (!beside) this.dropGroup(group);
      else if (wasSeen) this.activate(this.tabs.get(beside)!);
   }

   closeAll() {
      for (const tab of this.tabs.values()) tab.closed?.();
      this.root.remove();
   }

   private show(group: HTMLElement, tab?: Tab) {
      for (const handle of group.querySelectorAll<HTMLElement>('.tab')) {
         const other = this.tabs.get(handle)!;
         other.body.hidden = other !== tab;
         handle.ariaCurrent = String(other === tab);
      }
      group.querySelector<HTMLElement>('.launch')!.hidden = !!tab;
   }

   private put(tab: Tab, group: HTMLElement, before: Element | null = null) {
      group.querySelector('.handles')!.insertBefore(tab.handle, before);
      group.append(tab.body);
   }

   private createGroup() {
      const button = (className: string, vi: string, en: string, act: () => void) => {
         const made = named(make('button', { className: `icon ${className}` }), { vi, en });
         made.addEventListener('click', act);
         return made;
      };
      const start = (agent: string, name: string) => {
         const made = make(
            'button',
            { data: { launch: agent } },
            agentMark(agent || 'terminal'),
            name
         );
         made.addEventListener('click', () => {
            this.group = group;
            this.launch(agent);
         });
         return made;
      };
      const leave = make(
         'button',
         { className: 'leave' },
         say({ vi: 'Đóng khung này', en: 'Close this part' })
      );
      leave.addEventListener('click', () => this.dropGroup(group));
      const group: HTMLElement = make(
         'section',
         { className: 'group' },
         make(
            'div',
            { className: 'tabs' },
            make('div', { className: 'handles' }),
            button('add', 'Tab mới', 'New tab', () => {
               this.show(group);
               group.querySelector<HTMLElement>('.launch button')!.focus();
            }),
            button('split-right', 'Chia sang phải', 'Split to the right', () =>
               this.split(group, 'row')
            ),
            button('split-down', 'Chia xuống dưới', 'Split down', () => this.split(group, 'column'))
         ),
         make(
            'div',
            { className: 'launch' },
            make('p', {}, say({ vi: 'Mở trong workspace này', en: 'Open in this workspace' })),
            make('div', { className: 'row' }, ...LAUNCH.map(([agent, name]) => start(agent, name))),
            leave
         )
      );
      const tabs = group.firstElementChild as HTMLElement;
      tabs.addEventListener('dragover', (event) => this.dragged && event.preventDefault());
      tabs.addEventListener('drop', (event) => {
         const tab = this.dragged;
         if (!tab) return;
         event.preventDefault();
         const old = tab.handle.closest<HTMLElement>('.group')!;
         const before = (event.target as Element).closest('.tab');
         if (before === tab.handle) return;
         const beside = (tab.handle.nextElementSibling ??
            tab.handle.previousElementSibling) as HTMLElement | null;
         this.put(tab, group, before);
         if (old !== group) {
            if (beside) this.show(old, this.tabs.get(beside));
            else this.dropGroup(old);
         }
         this.activate(tab);
      });
      return group;
   }

   private split(group: HTMLElement, direction: Direction) {
      const fresh = this.createGroup();
      const parent = group.parentElement!;
      if (parent.dataset.direction === direction) group.after(this.divider(direction), fresh);
      else {
         const box = make('div', { className: 'split', data: { direction } });
         box.style.flexGrow = group.style.flexGrow;
         group.style.flexGrow = '';
         parent.insertBefore(box, group);
         box.append(group, this.divider(direction), fresh);
      }
      this.group = fresh;
      fresh.querySelector<HTMLElement>('.launch button')!.focus();
   }

   private dropGroup(group: HTMLElement) {
      if (this.root.querySelectorAll('.group').length === 1) return this.show(group);
      let gone = group;
      while (gone.parentElement !== this.root && gone.parentElement!.children.length === 1) {
         gone = gone.parentElement!;
      }
      (gone.previousElementSibling ?? gone.nextElementSibling)?.remove();
      gone.remove();
      this.group = this.root.querySelector('.group')!;
   }

   private divider(direction: Direction) {
      const line = make('div', { className: 'divider' });
      named(line, { vi: 'Kích thước khung', en: 'Size of the parts' });
      const side = direction === 'row' ? 'width' : 'height';
      onDivide(line, direction === 'row', () => {
         const parts = [...line.parentElement!.children].filter(
            (part) => !part.classList.contains('divider')
         ) as HTMLElement[];
         const sizes = parts.map((part) => part.getBoundingClientRect()[side]);
         parts.forEach((part, index) => (part.style.flexGrow = String(sizes[index])));
         const next = parts.indexOf(line.nextElementSibling as HTMLElement);
         return (by) => {
            const [before, after] = [sizes[next - 1], sizes[next]];
            const moved = Math.max(SMALLEST - before, Math.min(by, after - SMALLEST));
            parts[next - 1].style.flexGrow = String(before + moved);
            parts[next].style.flexGrow = String(after - moved);
         };
      });
      return line;
   }
}
